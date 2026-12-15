import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { inboxItem, mailMessage } from "@/db/schema";
import { enqueue } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";
import { isTelegramGroupItem, newerGroupEdit, type GroupMessageInfo } from "@/lib/telegram/group-intake";

export async function queueAnalysis(itemId: string) {
  const ai = await getSetting("ai");
  if (!ai.value.enabled || !ai.secret.apiKey) return false;
  await enqueue("inbox.analyze", { itemId }, { jobId: `inbox-${itemId}-${Date.now()}`, attempts: 2 });
  return true;
}

export async function createInboxItem(input: {
  source: "email" | "telegram" | "manual" | "document"; sourceRef?: string | null; title: string; body: string;
  groupMessage?: GroupMessageInfo; fromLabel?: string | null; documentIds?: string[]; userId?: string | null; clientId?: string | null; analyze?: boolean;
}) {
  const values = {
    source: input.source, sourceRef: input.sourceRef ?? null, title: input.title.slice(0, 300) || "(без темы)", body: input.body.slice(0, 100_000),
    groupMessage: input.groupMessage, fromLabel: input.fromLabel ?? null, documentIds: input.documentIds ?? [], userId: input.userId ?? null, clientId: input.clientId ?? null,
  };
  const groupRef = isTelegramGroupItem(input) ? values.sourceRef : null;
  const insert = async (database: Pick<typeof db, "insert">) => {
    const [row] = await database.insert(inboxItem).values(values).returning({ id: inboxItem.id });
    return row.id;
  };
  // Telegram may deliver the same update again. Serialize the lookup and insert per group message.
  const result = groupRef ? await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${groupRef}, 0))`);
    const [existing] = await tx.select({
      id: inboxItem.id, info: inboxItem.groupMessage, status: inboxItem.status, body: inboxItem.body,
    }).from(inboxItem).where(and(eq(inboxItem.source, "telegram"), eq(inboxItem.sourceRef, groupRef)))
      .limit(1).for("update");
    if (!existing) return { id: await insert(tx), needsAnalysis: true };
    const next = input.groupMessage;
    if (!next || !newerGroupEdit(existing.info, next)) return { id: existing.id, needsAnalysis: false };
    const changed = (existing.info?.text ?? existing.body) !== next.text;
    const reopen = changed && existing.status !== "done" && existing.status !== "dismissed";
    // Never reapply a decision or create a second task when Telegram edits the source.
    await tx.update(inboxItem).set({
      groupMessage: next,
      ...(changed ? { title: values.title, body: values.body, fromLabel: values.fromLabel } : {}),
      ...(reopen ? { status: "new" as const, ai: null, aiError: null, aiModel: null } : {}),
    }).where(eq(inboxItem.id, existing.id));
    return { id: existing.id, needsAnalysis: reopen };
  }) : { id: await insert(db), needsAnalysis: true };
  if (!result.needsAnalysis) return result.id;

  const queued = input.analyze !== false ? await queueAnalysis(result.id).catch(async (error: unknown) => {
    if (!groupRef) throw error;
    await db.update(inboxItem).set({ status: "error", aiError: "Не удалось поставить сообщение в очередь. Запустите разбор повторно." })
      .where(and(eq(inboxItem.id, result.id), eq(inboxItem.status, "new")));
    return false;
  }) : false;
  if (!queued && !groupRef) {
    const { afterAnalysis } = await import("./notify");
    await afterAnalysis(result.id).catch(() => undefined);
  }
  return result.id;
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
