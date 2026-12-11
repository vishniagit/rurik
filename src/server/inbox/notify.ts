import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, inboxItem, mailAccount, mailMessage } from "@/db/schema";
import type { AiSuggestion } from "@/lib/ai/schema";
import { enqueue } from "@/lib/queue";
import { isTelegramGroupItem } from "@/lib/telegram/group-intake";
import { adminIds, notifyUsers } from "@/server/notify";

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);

/** After AI analysis (or right away when AI is off): tell the right people. */
export async function afterAnalysis(itemId: string) {
  const [item] = await db.select().from(inboxItem).where(eq(inboxItem.id, itemId));
  if (!item) return;
  if (item.source === "telegram" && !isTelegramGroupItem(item)) {
    await enqueue("telegram.inboxResult", { itemId }).catch(() => undefined);
    return;
  }
  if (item.source === "email") await notifyNewEmail(itemId);
}

export async function notifyNewEmail(itemId: string) {
  const [row] = await db
    .select({ item: inboxItem, ownerUserId: mailAccount.ownerUserId, clientOwner: client.ownerId, clientName: client.name })
    .from(inboxItem)
    .innerJoin(mailMessage, eq(sql`${mailMessage.id}::text`, inboxItem.sourceRef))
    .innerJoin(mailAccount, eq(mailAccount.id, mailMessage.accountId))
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .where(eq(inboxItem.id, itemId));
  if (!row) return;
  const recipients = row.ownerUserId ? [row.ownerUserId] : row.clientOwner ? [row.clientOwner] : await adminIds();
  const s = row.item.ai as AiSuggestion | null;
  const text = [
    `✉️ <b>${esc(row.item.title || "(без темы)")}</b>`,
    `От: ${esc(row.item.fromLabel ?? "—")}${row.clientName ? ` · ${esc(row.clientName)}` : ""}`,
    s?.summary ? esc(s.summary) : null,
    s?.urgency === "high" ? "Срочно!" : null,
  ].filter(Boolean).join("\n");
  await notifyUsers(recipients, "newEmail", text, `/inbox/${itemId}`);
}
