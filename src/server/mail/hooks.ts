/** Called for every new incoming email: rules, inbox triage, reopening and automation rules. */
export async function onIncomingEmail(messageId: string): Promise<void> {
  const { db } = await import("@/db");
  const { mailMessage, mailThread } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const [m] = await db.select({ clientId: mailMessage.clientId, threadId: mailMessage.threadId, date: mailMessage.date }).from(mailMessage).where(eq(mailMessage.id, messageId));
  // A new letter reopens a closed or snoozed conversation (a rule below may close it again).
  if (m) await db.update(mailThread).set({ status: "open", snoozedUntil: null, snoozedBy: null }).where(eq(mailThread.id, m.threadId));
  // Rules act on fresh mail only: the first sync of a new mailbox loads weeks of history.
  const fresh = !!m && Date.now() - m.date.getTime() < 2 * 3_600_000;
  const { applyMailRules } = await import("./rules");
  const ruled = fresh ? await applyMailRules(messageId) : { skipInbox: false };
  if (!ruled.skipInbox) {
    const { createInboxItemFromEmail } = await import("@/server/inbox/create");
    await createInboxItemFromEmail(messageId);
  }
  if (m?.clientId && fresh) {
    const { emitEvent } = await import("@/server/automations/emit");
    await emitEvent("mail.received", { clientId: m.clientId, threadId: m.threadId, messageId });
  }
}
