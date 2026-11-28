/** Called for every new incoming email; Stage 4 (Входящие + AI) plugs in here. */
export async function onIncomingEmail(messageId: string): Promise<void> {
  const { createInboxItemFromEmail } = await import("@/server/inbox/create");
  await createInboxItemFromEmail(messageId);
}
