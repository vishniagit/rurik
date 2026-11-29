/** Called for every new incoming email: inbox triage + automation rules («письмо от клиента»). */
export async function onIncomingEmail(messageId: string): Promise<void> {
  const { createInboxItemFromEmail } = await import("@/server/inbox/create");
  await createInboxItemFromEmail(messageId);
  const { db } = await import("@/db");
  const { mailMessage } = await import("@/db/schema");
  const { eq } = await import("drizzle-orm");
  const [m] = await db.select({ clientId: mailMessage.clientId, threadId: mailMessage.threadId, date: mailMessage.date }).from(mailMessage).where(eq(mailMessage.id, messageId));
  // A new letter in a closed conversation reopens it.
  const { mailThread } = await import("@/db/schema");
  if (m) await db.update(mailThread).set({ status: "open" }).where(eq(mailThread.id, m.threadId));
  // Only fresh mail triggers rules: the first sync of a new mailbox loads weeks of history.
  if (m?.clientId && Date.now() - m.date.getTime() < 2 * 3_600_000) {
    const { emitEvent } = await import("@/server/automations/emit");
    await emitEvent("mail.received", { clientId: m.clientId, threadId: m.threadId, messageId });
  }
}
