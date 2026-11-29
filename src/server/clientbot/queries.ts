import "server-only";
import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, clientChat, clientChatMessage, document, user } from "@/db/schema";

/** With «только свои клиенты», a manager sees chats of own clients, unlinked chats and chats assigned to them. */
function scopeWhere(scopeOwner: string | null) {
  return scopeOwner ? or(isNull(clientChat.clientId), eq(client.ownerId, scopeOwner), eq(clientChat.assigneeId, scopeOwner)) : undefined;
}

export async function listChats(f: { box?: string; meId: string; scopeOwner: string | null }) {
  const where = [scopeWhere(f.scopeOwner)];
  if (f.box === "mine") where.push(eq(clientChat.assigneeId, f.meId));
  if (f.box === "closed") where.push(eq(clientChat.status, "closed"));
  else if (f.box !== "all") where.push(eq(clientChat.status, "open"));
  return db.select({
    id: clientChat.id, name: clientChat.name, tgUsername: clientChat.tgUsername, lastText: clientChat.lastText, lastMessageAt: clientChat.lastMessageAt,
    unread: clientChat.unread, status: clientChat.status, clientId: clientChat.clientId, clientName: client.name, assigneeName: user.name, blocked: clientChat.blocked,
  }).from(clientChat).leftJoin(client, eq(client.id, clientChat.clientId)).leftJoin(user, eq(user.id, clientChat.assigneeId))
    .where(and(...where)).orderBy(desc(clientChat.lastMessageAt)).limit(300);
}

export async function getChat(id: string, scopeOwner: string | null) {
  const [c] = await db.select({ chat: clientChat, clientName: client.name }).from(clientChat).leftJoin(client, eq(client.id, clientChat.clientId))
    .where(and(eq(clientChat.id, id), scopeWhere(scopeOwner)));
  if (!c) return null;
  const messages = await db.select({ m: clientChatMessage, senderName: user.name, docTitle: document.title })
    .from(clientChatMessage).leftJoin(user, eq(user.id, clientChatMessage.sentBy)).leftJoin(document, eq(document.id, clientChatMessage.documentId))
    .where(eq(clientChatMessage.chatId, id)).orderBy(asc(clientChatMessage.createdAt)).limit(1000);
  return { ...c.chat, clientName: c.clientName, messages };
}

export async function unreadChats(scopeOwner: string | null) {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(clientChat).leftJoin(client, eq(client.id, clientChat.clientId))
    .where(and(sql`${clientChat.unread} > 0`, eq(clientChat.status, "open"), scopeWhere(scopeOwner)));
  return r?.n ?? 0;
}

export async function chatsForClient(clientId: string) {
  return db.select({ id: clientChat.id, name: clientChat.name, lastText: clientChat.lastText, lastMessageAt: clientChat.lastMessageAt, unread: clientChat.unread })
    .from(clientChat).where(eq(clientChat.clientId, clientId)).orderBy(desc(clientChat.lastMessageAt));
}
