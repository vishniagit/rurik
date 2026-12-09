import { and, asc, desc, eq, gt, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  automationRule, automationRun, billingDoc, client, contact, deal, mailMessage, mailThread, note, pipelineStage, task,
  type AutomationAction, type AutomationTrigger,
} from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { escHtml } from "@/lib/html";
import { logActivity } from "@/server/activity";
import { adminIds, notifyUsers } from "@/server/notify";
import { moscowToUtc } from "@/lib/validation/crm";
import { addDays, todayMsk } from "@/server/billing/service";
import { emitEvent, type AutomationEvent, type EventPayload } from "./emit";

export const AUTO_TASK_NOTE = "Создано автоматизацией";

type Ctx = {
  clientId: string | null; dealId: string | null; ownerId: string | null; clientName: string; dealTitle: string; amount: string;
  days: number | null; invoice: string; threadId: string | null; depth: number; actorId: string | null;
};

const fill = (s: string, c: Ctx) =>
  s.replaceAll("{клиент}", c.clientName).replaceAll("{сделка}", c.dealTitle).replaceAll("{сумма}", c.amount)
    .replaceAll("{дней}", c.days != null ? String(c.days) : "").replaceAll("{счёт}", c.invoice).replaceAll("{счет}", c.invoice);

async function context(p: EventPayload & { taskOwner?: string | null }, actorId: string | null): Promise<Ctx> {
  const [d] = p.dealId ? await db.select().from(deal).where(eq(deal.id, p.dealId)) : [];
  const clientId = p.clientId ?? d?.clientId ?? null;
  const [c] = clientId ? await db.select().from(client).where(eq(client.id, clientId)) : [];
  const [inv] = p.invoiceId ? await db.select({ number: billingDoc.number, total: billingDoc.total, paid: billingDoc.paidTotal }).from(billingDoc).where(eq(billingDoc.id, p.invoiceId)) : [];
  const fmt = (n: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(n) + " ₽";
  return {
    clientId, dealId: d?.id ?? p.dealId ?? null, ownerId: p.taskOwner ?? d?.ownerId ?? c?.ownerId ?? null,
    clientName: c?.name ?? "", dealTitle: d?.title ?? "",
    amount: inv ? fmt(Number(inv.total) - Number(inv.paid)) : d?.amount ? fmt(Number(d.amount)) : "",
    days: p.days ?? null, invoice: inv ? `№ ${inv.number}` : "", threadId: p.threadId ?? null, depth: p.depth ?? 0, actorId,
  };
}

async function runAction(a: AutomationAction, c: Ctx, ruleName: string) {
  switch (a.type) {
    case "create_task": {
      const assignee = a.assignee === "owner" ? c.ownerId : a.assignee;
      const due = moscowToUtc(addDays(todayMsk(), Math.max(0, a.dueInDays)), "23:59");
      const [t] = await db.insert(task).values({
        title: fill(a.title, c).slice(0, 300), description: `${AUTO_TASK_NOTE} «${ruleName}»`, dueAt: due, priority: a.priority ?? "normal",
        assigneeId: assignee, clientId: c.clientId, dealId: c.dealId,
      }).returning({ id: task.id });
      if (c.clientId) await logActivity({ clientId: c.clientId, dealId: c.dealId, type: "task_created", summary: fill(a.title, c), refType: "task", refId: t.id });
      if (assignee) await notifyUsers([assignee], "automations", `⚙️ ${escHtml(fill(a.title, c))}${c.clientName ? `\n${escHtml(c.clientName)}` : ""}`, "/tasks");
      return "задача";
    }
    case "notify": {
      const to = a.to === "owner" ? [c.ownerId] : a.to === "admins" ? await adminIds() : [a.to];
      await notifyUsers(to, "automations", `⚙️ ${escHtml(fill(a.text, c))}`, c.dealId ? `/deals/${c.dealId}` : c.clientId ? `/clients/${c.clientId}` : "/dashboard");
      return "уведомление";
    }
    case "add_note": {
      if (!c.clientId) return "нет клиента";
      await db.insert(note).values({ clientId: c.clientId, dealId: c.dealId, body: fill(a.text, c), source: "app" });
      await logActivity({ clientId: c.clientId, dealId: c.dealId, type: "note_added", summary: fill(a.text, c).slice(0, 280) });
      return "заметка";
    }
    case "set_stage": {
      if (!c.dealId) return "нет сделки";
      const [stage] = await db.select().from(pipelineStage).where(eq(pipelineStage.id, a.stageId));
      if (!stage) return "этап не найден";
      const [prev] = await db.select({ stageId: deal.stageId, closedAt: deal.closedAt }).from(deal).where(eq(deal.id, c.dealId));
      if (prev?.stageId === stage.id) return "этап уже такой";
      await db.update(deal).set({ stageId: stage.id, closedAt: stage.kind === "open" ? null : prev?.closedAt ?? new Date() }).where(eq(deal.id, c.dealId));
      await logActivity({ clientId: c.clientId, dealId: c.dealId, type: "deal_stage", summary: `«${c.dealTitle}» → ${stage.name} (автоматизация)` });
      await emitEvent("deal.stage_changed", { dealId: c.dealId, clientId: c.clientId, stageId: stage.id, depth: c.depth + 1 });
      return "этап";
    }
    case "assign_owner": {
      if (c.dealId) await db.update(deal).set({ ownerId: a.userId }).where(eq(deal.id, c.dealId));
      else if (c.clientId) await db.update(client).set({ ownerId: a.userId }).where(eq(client.id, c.clientId));
      return "ответственный";
    }
    case "send_email": {
      if (!c.clientId) return "нет клиента";
      const tpl = (await getSetting("templates")).value.items.find((t) => t.id === a.templateId);
      if (!tpl) throw new Error("Шаблон письма не найден");
      const [ct] = await db.select({ email: contact.email, name: contact.name }).from(contact)
        .where(and(eq(contact.clientId, c.clientId), isNotNull(contact.email))).orderBy(desc(contact.isPrimary)).limit(1);
      const [cl] = await db.select({ email: client.email }).from(client).where(eq(client.id, c.clientId));
      const to = ct?.email ?? cl?.email;
      if (!to) throw new Error("У клиента нет email");
      const text = fill(tpl.body, c).replaceAll("{контакт}", ct?.name ?? "").replaceAll("{менеджер}", "");
      const sender = c.ownerId ?? c.actorId;
      if (!sender) throw new Error("Не определён отправитель письма");
      const { sendMail } = await import("@/server/mail/send");
      await sendMail({ accountId: a.accountId, to: [{ address: to, name: ct?.name ?? "" }], cc: [], subject: fill(tpl.subject, c) || tpl.name, text, userId: sender, clientId: c.clientId });
      return "письмо";
    }
  }
}

async function fire(rule: typeof automationRule.$inferSelect, entityKey: string, payload: EventPayload & { taskOwner?: string | null }) {
  // Claim first: a rule never fires twice for the same occurrence, even with two workers.
  const [run] = await db.insert(automationRun).values({ ruleId: rule.id, entityKey, ok: true, message: "…" }).onConflictDoNothing().returning({ id: automationRun.id });
  if (!run) return false;
  const done: string[] = [];
  let c: Ctx | null = null;
  try {
    c = await context(payload, rule.createdBy);
    for (const a of rule.actions) done.push(await runAction(a, c, rule.name));
    await db.update(automationRun).set({ message: `${c.clientName || c.dealTitle || "—"}: ${done.join(", ")}` }).where(eq(automationRun.id, run.id));
  } catch (e) {
    await db.update(automationRun).set({ ok: false, message: `${c?.clientName || "—"}: ${(e as Error).message}`.slice(0, 500) }).where(eq(automationRun.id, run.id));
  }
  await db.update(automationRule).set({ runCount: sql`${automationRule.runCount} + 1`, lastRunAt: new Date() }).where(eq(automationRule.id, rule.id));
  return true;
}

async function rulesFor(type: AutomationTrigger["type"]) {
  const rows = await db.select().from(automationRule).where(eq(automationRule.enabled, true)).orderBy(asc(automationRule.createdAt));
  return rows.filter((r) => r.trigger.type === type);
}

/** Event-driven rules (stage change, new client, incoming email, overdue invoice). */
export async function runEvent(event: AutomationEvent, p: EventPayload) {
  const rules = await rulesFor(event);
  let n = 0;
  for (const r of rules) {
    const t = r.trigger;
    if (t.type === "deal.stage_changed") {
      if (!p.dealId || !p.stageId) continue;
      if (t.stageId && t.stageId !== p.stageId) continue;
      if (t.stageKind) {
        const [s] = await db.select({ kind: pipelineStage.kind }).from(pipelineStage).where(eq(pipelineStage.id, p.stageId));
        if (s?.kind !== t.stageKind) continue;
      }
      if (await fire(r, `stage:${p.dealId}:${p.stageId}:${p.eventId ?? "-"}`, p)) n++;
    } else if (t.type === "client.created" && p.clientId) {
      if (await fire(r, `client:${p.clientId}`, p)) n++;
    } else if (t.type === "mail.received" && p.clientId && p.messageId) {
      if (await fire(r, `mail:${p.messageId}`, p)) n++;
    } else if (t.type === "invoice.overdue" && p.invoiceId && (p.days ?? 0) >= t.days) {
      if (await fire(r, `invoice:${p.invoiceId}`, p)) n++;
    }
  }
  return { event, fired: n };
}

/** Time-based rules, checked hourly: no reply to a client's email, idle deal, overdue task. */
export async function automationsTick() {
  let n = 0;
  for (const r of await rulesFor("mail.no_reply")) {
    const t = r.trigger as Extract<AutomationTrigger, { type: "mail.no_reply" }>;
    const cutoff = new Date(Date.now() - t.days * 86_400_000);
    // Threads with a client whose latest message is incoming and older than N days (only the last 30 days are considered).
    const rows = await db.execute<{ thread_id: string; client_id: string; message_id: string }>(sql`
      select distinct on (m.thread_id) m.thread_id, t.client_id, m.id as message_id, m.direction, m.date
      from ${mailMessage} m join ${mailThread} t on t.id = m.thread_id
      where t.client_id is not null and t.archived = false and m.date > now() - interval '30 days'
      order by m.thread_id, m.date desc`);
    for (const row of rows as unknown as { thread_id: string; client_id: string; message_id: string; direction: string; date: Date }[]) {
      if (row.direction !== "in" || new Date(row.date) > cutoff) continue;
      if (await fire(r, `noreply:${row.message_id}`, { clientId: row.client_id, threadId: row.thread_id, days: t.days })) n++;
    }
  }
  for (const r of await rulesFor("deal.idle")) {
    const t = r.trigger as Extract<AutomationTrigger, { type: "deal.idle" }>;
    const cutoff = new Date(Date.now() - t.days * 86_400_000);
    const rows = await db.select({ id: deal.id, clientId: deal.clientId, updatedAt: deal.updatedAt, last: client.lastActivityAt })
      .from(deal).innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId)).innerJoin(client, eq(client.id, deal.clientId))
      .where(and(isNull(deal.deletedAt), eq(pipelineStage.kind, "open"), lt(deal.updatedAt, cutoff)));
    for (const d of rows) {
      if (d.last && d.last > cutoff) continue;
      const since = (d.last && d.last > d.updatedAt ? d.last : d.updatedAt).toISOString().slice(0, 10);
      if (await fire(r, `idle:${d.id}:${since}`, { dealId: d.id, clientId: d.clientId, days: t.days })) n++;
    }
  }
  for (const r of await rulesFor("task.overdue")) {
    const rows = await db.select({ id: task.id, clientId: task.clientId, dealId: task.dealId, dueAt: task.dueAt, assigneeId: task.assigneeId }).from(task)
      .where(and(eq(task.status, "open"), eq(task.isPrivate, false), lt(task.dueAt, new Date()), gt(task.dueAt, new Date(Date.now() - 30 * 86_400_000)),
        // Tasks made by rules never trigger rules again (no chains).
        sql`coalesce(${task.description}, '') not like ${`${AUTO_TASK_NOTE}%`}`));
    for (const tk of rows) {
      if (await fire(r, `task:${tk.id}:${tk.dueAt?.toISOString()}`, { clientId: tk.clientId, dealId: tk.dealId, taskOwner: tk.assigneeId })) n++;
    }
  }
  return { fired: n };
}

export async function recentRuns(limit = 40) {
  return db.select({ id: automationRun.id, ruleId: automationRun.ruleId, ruleName: automationRule.name, ok: automationRun.ok, message: automationRun.message, createdAt: automationRun.createdAt })
    .from(automationRun).innerJoin(automationRule, eq(automationRule.id, automationRun.ruleId)).orderBy(desc(automationRun.createdAt)).limit(limit);
}

