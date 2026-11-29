import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { mailMessage, mailRule, mailThread, user, type MailRuleConditions } from "@/db/schema";
import { escHtml } from "@/lib/html";

type Mail = { fromAddr: string | null; fromName: string | null; to: { address: string }[]; subject: string; textBody: string | null; accountId: string };

/** All given conditions must hold; a rule without conditions matches nothing. Several values may be separated by «;». */
export function ruleMatches(c: MailRuleConditions, m: Mail) {
  const has = (haystack: string, needles: string) => {
    const list = needles.split(";").map((s) => s.trim().toLowerCase()).filter(Boolean);
    return list.some((n) => haystack.toLowerCase().includes(n));
  };
  const checks: boolean[] = [];
  if (c.from?.trim()) checks.push(has(`${m.fromName ?? ""} ${m.fromAddr ?? ""}`, c.from));
  if (c.to?.trim()) checks.push(has(m.to.map((x) => x.address).join(" "), c.to));
  if (c.subject?.trim()) checks.push(has(m.subject, c.subject));
  if (c.body?.trim()) checks.push(has(m.textBody ?? "", c.body));
  if (c.accountId) checks.push(m.accountId === c.accountId);
  return checks.length > 0 && checks.every(Boolean);
}

/** Apply the rules to a new incoming letter. Returns whether it should stay out of «Входящие» triage. */
export async function applyMailRules(messageId: string) {
  const [m] = await db.select().from(mailMessage).where(eq(mailMessage.id, messageId));
  if (!m || m.direction !== "in") return { skipInbox: false };
  const rules = await db.select().from(mailRule).where(eq(mailRule.enabled, true)).orderBy(asc(mailRule.position), asc(mailRule.createdAt));
  let skipInbox = false;
  for (const r of rules) {
    if (!ruleMatches(r.conditions, m)) continue;
    const a = r.actions;
    const set: Partial<typeof mailThread.$inferInsert> = {};
    if (a.assigneeId) {
      const [u] = await db.select({ id: user.id, banned: user.banned, role: user.role }).from(user).where(eq(user.id, a.assigneeId));
      const { canSeeThread } = await import("./access");
      if (u && !u.banned && (await canSeeThread({ id: u.id, role: u.role ?? "manager" }, m.threadId))) set.assigneeId = u.id;
    }
    if (a.close) set.status = "closed";
    if (a.archive) set.archived = true;
    if (Object.keys(set).length) await db.update(mailThread).set(set).where(eq(mailThread.id, m.threadId));
    if (a.labelId) {
      await db.update(mailThread).set({ labels: sql`case when ${a.labelId} = any(${mailThread.labels}) then ${mailThread.labels} else array_append(${mailThread.labels}, ${a.labelId}) end` }).where(eq(mailThread.id, m.threadId));
    }
    if (a.markRead) {
      await db.update(mailMessage).set({ isRead: true }).where(eq(mailMessage.id, m.id));
      await db.update(mailThread).set({ unreadCount: sql`greatest(0, ${mailThread.unreadCount} - 1)` }).where(eq(mailThread.id, m.threadId));
    }
    if (a.notify && set.assigneeId) {
      const { notifyUsers } = await import("@/server/notify");
      await notifyUsers([set.assigneeId], "newEmail", `✉️ ${escHtml(r.name)}: <b>${escHtml(m.subject || "(без темы)")}</b>\nот ${escHtml(m.fromName || m.fromAddr || "")}`, `/mail/${m.threadId}`);
    }
    if (a.skipInbox) skipInbox = true;
    await db.update(mailRule).set({ matched: sql`${mailRule.matched} + 1` }).where(eq(mailRule.id, r.id));
  }
  return { skipInbox };
}
