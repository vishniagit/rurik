"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { assistantChat, client, note, task } from "@/db/schema";
import { requireUser, requireWriter } from "@/lib/auth/session";
import { moscowToUtc } from "@/lib/validation/crm";
import { logActivity } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string };

/** Execute (or dismiss) a proposal the assistant made — validated against what's stored in the chat, not what the browser sends. */
export async function resolveProposal(chatId: string, proposalId: string, accept: boolean): Promise<R> {
  const me = await requireWriter();
  return db.transaction(async (tx) => resolveInTx(tx, me, chatId, proposalId, accept));
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function resolveInTx(tx: Tx, me: { id: string }, chatId: string, proposalId: string, accept: boolean): Promise<R> {
  // Row lock: a double click or a second tab waits and then sees the proposal already handled.
  const [chat] = await tx.select().from(assistantChat).where(and(eq(assistantChat.id, chatId), eq(assistantChat.userId, me.id))).for("update");
  if (!chat) return { ok: false, error: "Диалог не найден" };
  const msg = chat.messages.find((m) => m.proposals?.some((p) => p.id === proposalId));
  const p = msg?.proposals?.find((x) => x.id === proposalId);
  if (!p) return { ok: false, error: "Предложение не найдено" };
  if (p.status !== "pending") return { ok: true, message: "Уже обработано" };
  let message = "Отклонено";
  if (accept) {
    const validClient = async (id: string | null) => (id ? !!(await tx.select({ id: client.id }).from(client).where(and(eq(client.id, id), isNull(client.deletedAt))))[0] : true);
    if (p.type === "task") {
      if (!(await validClient(p.clientId))) return { ok: false, error: "Клиент не найден" };
      const [t] = await tx.insert(task).values({
        title: p.title.slice(0, 300), description: p.details, dueAt: p.dueDate ? moscowToUtc(p.dueDate, "23:59") : null, assigneeId: me.id,
        clientId: p.clientId, dealId: p.dealId, createdBy: me.id,
      }).returning({ id: task.id });
      if (p.clientId) await logActivity({ clientId: p.clientId, dealId: p.dealId, type: "task_created", summary: p.title, refType: "task", refId: t.id, actorId: me.id }, tx);
      message = "Задача создана";
    } else if (p.type === "note") {
      if (!(await validClient(p.clientId))) return { ok: false, error: "Клиент не найден" };
      const [n] = await tx.insert(note).values({ clientId: p.clientId, dealId: p.dealId, body: p.text.slice(0, 5000), source: "ai", createdBy: me.id }).returning({ id: note.id });
      await logActivity({ clientId: p.clientId, dealId: p.dealId, type: "note_added", summary: p.text.slice(0, 280), refType: "note", refId: n.id, actorId: me.id }, tx);
      message = "Заметка добавлена";
    } else {
      message = "Черновик открыт";
    }
  }
  const messages = chat.messages.map((m) => (m.proposals ? { ...m, proposals: m.proposals.map((x) => (x.id === proposalId ? { ...x, status: accept ? "done" : "dismissed" } : x)) } : m)) as typeof chat.messages;
  await tx.update(assistantChat).set({ messages }).where(eq(assistantChat.id, chatId));
  revalidatePath("/tasks");
  return { ok: true, message };
}

export async function deleteChat(chatId: string): Promise<R> {
  const me = await requireUser();
  await db.delete(assistantChat).where(and(eq(assistantChat.id, chatId), eq(assistantChat.userId, me.id)));
  revalidatePath("/assistant");
  return { ok: true, message: "Диалог удалён" };
}
