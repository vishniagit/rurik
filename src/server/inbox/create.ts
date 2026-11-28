import { eq } from "drizzle-orm";
import { db } from "@/db";
import { inboxItem, mailMessage } from "@/db/schema";
import { enqueue } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";

export async function queueAnalysis(itemId: string) {
  const ai = await getSetting("ai");
  if (!ai.value.enabled || !ai.secret.apiKey) return false;
  await enqueue("inbox.analyze", { itemId }, { jobId: `inbox-${itemId}-${Date.now()}`, attempts: 2 });
  return true;
}

export async function createInboxItem(input: {
  source: "email" | "telegram" | "manual" | "document"; sourceRef?: string | null; title: string; body: string;
  fromLabel?: string | null; documentIds?: string[]; userId?: string | null; clientId?: string | null; analyze?: boolean;
}) {
  const [row] = await db.insert(inboxItem).values({
    source: input.source, sourceRef: input.sourceRef ?? null, title: input.title.slice(0, 300) || "(без темы)", body: input.body.slice(0, 100_000),
    fromLabel: input.fromLabel ?? null, documentIds: input.documentIds ?? [], userId: input.userId ?? null, clientId: input.clientId ?? null,
  }).returning({ id: inboxItem.id });
  const queued = input.analyze !== false ? await queueAnalysis(row.id) : false;
  if (!queued) {
    const { afterAnalysis } = await import("./notify");
    await afterAnalysis(row.id).catch(() => undefined);
  }
  return row.id;
}

/** Hook from mail sync: every new incoming email becomes an inbox item. */
export async function createInboxItemFromEmail(messageId: string): Promise<void> {
  const [m] = await db.select().from(mailMessage).where(eq(mailMessage.id, messageId));
  if (!m || m.direction !== "in") return;
  const ai = (await getSetting("ai")).value;
  await createInboxItem({
    source: "email", sourceRef: m.id, title: m.subject, body: m.textBody ?? "",
    fromLabel: m.fromName ? `${m.fromName} <${m.fromAddr}>` : m.fromAddr, clientId: m.clientId,
    documentIds: m.attachments.map((a) => a.documentId).filter(Boolean) as string[],
    analyze: ai.analyzeEmails,
  });
}
