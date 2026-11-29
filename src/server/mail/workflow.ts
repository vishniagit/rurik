import "server-only";
import { and, eq, gt, sql } from "drizzle-orm";
import { db } from "@/db";
import { mailFollowup, mailMessage, mailOutbox, mailThread, user, type OutboxPayload } from "@/db/schema";
import { enqueue, queue } from "@/lib/queue";
import { escHtml } from "@/lib/html";
import { sendMail } from "./send";

export async function scheduleSend(input: { accountId: string; userId: string; payload: OutboxPayload; sendAt: Date }) {
  const [row] = await db.insert(mailOutbox).values({ accountId: input.accountId, userId: input.userId, payload: input.payload, sendAt: input.sendAt }).returning({ id: mailOutbox.id });
  await enqueue("mail.send", { outboxId: row.id }, { jobId: `outbox-${row.id}`, delay: Math.max(0, input.sendAt.getTime() - Date.now()), attempts: 3, backoff: { type: "exponential", delay: 60_000 } });
  return row.id;
}

/** Worker: send a scheduled message. Claimed atomically; once SMTP accepted it, it is never sent again. */
export async function sendOutbox(outboxId: string) {
  const [o] = await db.update(mailOutbox).set({ status: "sending", claimedAt: new Date() })
    .where(and(eq(mailOutbox.id, outboxId), sql`${mailOutbox.smtpDoneAt} is null`,
      sql`(${mailOutbox.status} in ('scheduled', 'failed') or (${mailOutbox.status} = 'sending' and ${mailOutbox.claimedAt} < now() - interval '15 minutes'))`)).returning();
  if (!o) return { skipped: "not scheduled" };
  const fail = async (message: string) => {
    await db.update(mailOutbox).set({ status: "failed", error: message.slice(0, 500) }).where(eq(mailOutbox.id, outboxId));
    const { notifyUsers } = await import("@/server/notify");
    await notifyUsers([o.userId], "newEmail", `⚠️ Не удалось отправить запланированное письмо «${escHtml(o.payload.subject || "(без темы)")}»: ${escHtml(message.slice(0, 200))}`, "/mail?box=scheduled").catch(() => undefined);
  };
  // The sender may have been switched off, made read-only or lost the mailbox since scheduling.
  const [u] = await db.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, o.userId));
  const { visibleAccountIds } = await import("./access");
  if (!u || u.banned || u.role === "observer" || !(await visibleAccountIds({ id: o.userId, role: u.role ?? "manager" })).includes(o.accountId)) {
    await fail("у сотрудника больше нет доступа к ящику");
    return { skipped: "no access" };
  }
  try {
    const p = o.payload;
    const r = await sendMail({
      accountId: o.accountId, to: p.to, cc: p.cc, subject: p.subject, text: p.text, replyToMessageId: p.replyTo, documentIds: p.documentIds,
      userId: o.userId, clientId: p.clientId,
      afterSmtp: async () => { await db.update(mailOutbox).set({ smtpDoneAt: new Date(), status: "sent" }).where(eq(mailOutbox.id, outboxId)); },
    });
    await db.update(mailOutbox).set({ status: "sent", threadId: r.threadId, error: null }).where(eq(mailOutbox.id, outboxId));
    if (p.followupDays) await createFollowup(r.threadId, o.userId, p.followupDays);
    return { sent: true };
  } catch (e) {
    const [cur] = await db.select({ smtpDoneAt: mailOutbox.smtpDoneAt }).from(mailOutbox).where(eq(mailOutbox.id, outboxId));
    if (cur?.smtpDoneAt) return { sent: true, warning: (e as Error).message }; // delivered; only bookkeeping failed — never resend
    await fail((e as Error).message);
    throw e;
  }
}

export async function cancelOutbox(id: string, userId: string) {
  const [o] = await db.update(mailOutbox).set({ status: "cancelled" })
    .where(and(eq(mailOutbox.id, id), eq(mailOutbox.userId, userId), sql`${mailOutbox.status} in ('scheduled', 'failed')`, sql`${mailOutbox.smtpDoneAt} is null`)).returning({ id: mailOutbox.id });
  if (o) await (await queue().getJob(`outbox-${id}`))?.remove().catch(() => undefined);
  return !!o;
}

export async function createFollowup(threadId: string, userId: string, days: number) {
  await db.update(mailFollowup).set({ status: "cancelled" }).where(and(eq(mailFollowup.threadId, threadId), eq(mailFollowup.status, "waiting")));
  await db.insert(mailFollowup).values({ threadId, userId, sentAt: new Date(), dueAt: new Date(Date.now() + days * 86_400_000) });
}

/** Periodic: replies close follow-ups; overdue ones remind the sender once. */
export async function followupsTick() {
  const waiting = await db.select({ f: mailFollowup, subject: mailThread.subject }).from(mailFollowup)
    .innerJoin(mailThread, eq(mailThread.id, mailFollowup.threadId)).where(eq(mailFollowup.status, "waiting"));
  const { notifyUsers } = await import("@/server/notify");
  let reminded = 0, replied = 0;
  for (const { f, subject } of waiting) {
    const [reply] = await db.select({ id: mailMessage.id }).from(mailMessage)
      .where(and(eq(mailMessage.threadId, f.threadId), eq(mailMessage.direction, "in"), gt(mailMessage.date, f.sentAt))).limit(1);
    if (reply) {
      await db.update(mailFollowup).set({ status: "replied" }).where(eq(mailFollowup.id, f.id));
      replied++;
    } else if (f.dueAt < new Date()) {
      const [claimed] = await db.update(mailFollowup).set({ status: "reminded" }).where(and(eq(mailFollowup.id, f.id), eq(mailFollowup.status, "waiting"))).returning({ id: mailFollowup.id });
      if (!claimed) continue;
      const days = Math.max(1, Math.round((Date.now() - f.sentAt.getTime()) / 86_400_000));
      await notifyUsers([f.userId], "newEmail", `⏰ Нет ответа ${days} дн. на письмо «${escHtml(subject || "(без темы)")}». Напомнить о себе?`, `/mail/${f.threadId}`).catch(() => undefined);
      await db.update(mailThread).set({ status: "open" }).where(eq(mailThread.id, f.threadId));
      reminded++;
    }
  }
  return { reminded, replied };
}

export async function followupFor(threadId: string) {
  const [f] = await db.select().from(mailFollowup).where(and(eq(mailFollowup.threadId, threadId), eq(mailFollowup.status, "waiting"))).limit(1);
  return f ?? null;
}

export async function scheduledFor(userId: string) {
  return db.select().from(mailOutbox).where(and(eq(mailOutbox.userId, userId), sql`${mailOutbox.status} in ('scheduled', 'failed', 'sending')`)).orderBy(mailOutbox.sendAt);
}



/** Bring back conversations whose snooze is over. */
export async function unsnoozeTick() {
  const back = await db.update(mailThread).set({ snoozedUntil: null, status: "open" }).where(sql`${mailThread.snoozedUntil} <= now()`)
    .returning({ id: mailThread.id, subject: mailThread.subject, by: mailThread.snoozedBy });
  const { notifyUsers } = await import("@/server/notify");
  for (const t of back) await notifyUsers([t.by], "newEmail", `⏰ Вы откладывали переписку «${escHtml(t.subject || "(без темы)")}» — пора вернуться`, `/mail/${t.id}`);
  return { returned: back.length };
}
