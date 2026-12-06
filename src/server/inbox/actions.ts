"use server";

import { clientInScope, documentInScope } from "@/server/scope";
import { isRestricted } from "@/server/documents/folders";

import { revalidatePath } from "next/cache";
import { eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { aiFeedback, client, document, inboxItem } from "@/db/schema";
import { aiSuggestionSchema, type AiSuggestion } from "@/lib/ai/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";
import { applySuggestion, type ClientChoice } from "./apply";
import { createInboxItem, queueAnalysis } from "./create";
import { canSeeInboxItem } from "./queries";

type R = { ok: boolean; error?: string; message?: string; id?: string; fieldErrors?: Record<string, string> };
const rv = () => { revalidatePath("/inbox", "layout"); revalidatePath("/clients", "layout"); revalidatePath("/tasks"); revalidatePath("/calendar"); };

export async function addManualItem(text: string, documentIds: string[] = []): Promise<R> {
  const me = await requireWriter();
  const body = text.trim();
  if (!body && !documentIds.length) return { ok: false, error: "Напишите текст или приложите файл" };
  const title = body.split("\n")[0].slice(0, 120) || "Файлы для разбора";
  const ids = z.array(z.uuid()).max(30).parse(documentIds);
  for (const docId of ids) {
    // «Входящие» and its summary are seen by everyone, so only files open to the sender and to others go in.
    const [d] = await db.select({ folderId: document.folderId }).from(document).where(eq(document.id, docId));
    if (!d || !(await documentInScope(me, docId)) || (await isRestricted(d.folderId))) return { ok: false, error: "Нет доступа к одному из файлов" };
  }
  const id = await createInboxItem({ source: "manual", title, body, fromLabel: me.name, userId: me.id, documentIds: ids });
  rv();
  return { ok: true, id, message: "Добавлено во входящие" };
}

export async function reanalyzeItem(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeInboxItem(me, id))) return { ok: false, error: "Нет доступа" };
  const [it] = await db.select({ status: inboxItem.status }).from(inboxItem).where(eq(inboxItem.id, id));
  if (!it || it.status === "done") return { ok: false, error: "Элемент уже разобран" };
  await db.update(inboxItem).set({ status: "analyzing", aiError: null }).where(eq(inboxItem.id, id));
  const queued = await queueAnalysis(id);
  if (!queued) {
    await db.update(inboxItem).set({ status: "new", aiError: "AI не настроен: добавьте ключ в Настройки → Подключения" }).where(eq(inboxItem.id, id));
    rv();
    return { ok: false, error: "AI не настроен — добавьте ключ Claude в Настройки → Подключения" };
  }
  rv();
  return { ok: true, message: "Отправлено на разбор" };
}

export async function dismissItem(id: string, dismissed = true): Promise<R> {
  const me = await requireWriter();
  if (!(await canSeeInboxItem(me, id))) return { ok: false, error: "Нет доступа" };
  await db.update(inboxItem).set({ status: dismissed ? "dismissed" : "new", processedBy: me.id, processedAt: new Date() }).where(eq(inboxItem.id, id));
  rv();
  return { ok: true, message: dismissed ? "Отклонено" : "Возвращено" };
}

const acceptSchema = z.object({
  suggestion: aiSuggestionSchema,
  actionIndexes: z.array(z.number().int()),
  clientChoice: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existing"), id: z.uuid() }),
    z.object({ mode: z.literal("new"), name: z.string().trim().min(1).max(200), inn: z.string().nullable().optional(), email: z.string().nullable().optional(), phone: z.string().nullable().optional() }),
    z.object({ mode: z.literal("none") }),
  ]),
});

export async function acceptItem(id: string, payload: unknown): Promise<R> {
  const me = await requireWriter();
  const parsed = acceptSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "Проверьте поля разбора" };
  const { suggestion, actionIndexes, clientChoice } = parsed.data;
  const chosen = clientChoice?.mode === "existing" ? clientChoice.id : !clientChoice && suggestion.client.match === "existing" ? suggestion.client.clientId : null;
  if (chosen && !(await clientInScope(me, chosen))) return { ok: false, error: "Нет доступа к этому клиенту" };
  if (!(await canSeeInboxItem(me, id))) return { ok: false, error: "Нет доступа" };
  const [item] = await db.select().from(inboxItem).where(eq(inboxItem.id, id));
  if (!item) return { ok: false, error: "Не найдено" };
  const original = item.ai as AiSuggestion | null;
  const notes = await feedbackNotes(item.title, original, suggestion, clientChoice, actionIndexes);
  if (notes) await db.insert(aiFeedback).values({ itemId: id, summary: notes, createdBy: me.id });
  try {
    const r = await applySuggestion(id, suggestion, { userId: me.id, actionIndexes, clientChoice: clientChoice as ClientChoice, actor: me });
    rv();
    return { ok: true, message: r.created.length ? `Готово: ${r.created.join(", ")}` : "Готово" };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function feedbackNotes(title: string, ai: AiSuggestion | null, s: AiSuggestion, choice: z.infer<typeof acceptSchema>["clientChoice"], actionIndexes: number[]) {
  if (!ai) return null;
  const parts: string[] = [];
  const aiClient = ai.client.match === "existing" ? ai.client.clientId : ai.client.match;
  const chosen = choice.mode === "existing" ? choice.id : choice.mode;
  if (aiClient !== chosen) {
    const name = async (v: string | null) => {
      if (!v || v === "new" || v === "none") return v === "new" ? "новый клиент" : "без клиента";
      const [c] = await db.select({ name: client.name }).from(client).where(eq(client.id, v));
      return c?.name ?? v;
    };
    parts.push(`клиент: AI выбрал «${await name(aiClient)}», правильно «${choice.mode === "new" ? `новый: ${choice.name}` : await name(chosen)}»`);
  }
  const dropped = s.actions.filter((_, i) => !actionIndexes.includes(i)).map((a) => a.title);
  if (dropped.length) parts.push(`лишние действия: ${dropped.join("; ")}`);
  if (JSON.stringify(ai.actions.map((a) => [a.type, a.title, a.date])) !== JSON.stringify(s.actions.map((a) => [a.type, a.title, a.date]))) parts.push("действия отредактированы");
  return parts.length ? `«${title.slice(0, 80)}»: ${parts.join(", ")}` : null;
}

export async function acceptConfident(ids: string[]): Promise<R> {
  const me = await requireWriter();
  const rows = await db.select().from(inboxItem).where(inArray(inboxItem.id, z.array(z.uuid()).parse(ids)));
  let n = 0;
  for (const r of rows) {
    const s = r.ai as AiSuggestion | null;
    if (r.status !== "suggested" || !s || s.client.match !== "existing" || s.client.confidence < 0.8) continue;
    if (!(await canSeeInboxItem(me, r.id))) continue;
    try {
      await applySuggestion(r.id, s, { userId: me.id, actionIndexes: s.actions.map((_, i) => i), actor: me });
      n++;
    } catch {
      /* already processed elsewhere */
    }
  }
  rv();
  return { ok: true, message: n ? `Принято: ${n}` : "Нет уверенных предложений" };
}

const aiSettingsSchema = z.object({
  enabled: z.preprocess((v) => v === "true", z.boolean()),
  analyzeEmails: z.preprocess((v) => v === "true", z.boolean()),
  autoApply: z.preprocess((v) => v === "true", z.boolean()),
  maskPii: z.preprocess((v) => v === "true", z.boolean()),
  assistantEnabled: z.preprocess((v) => v === "true", z.boolean()),
  autoApplyConfidence: z.preprocess((v) => (v === undefined || v === "" ? 0.9 : v), z.coerce.number().min(0.5, "От 0,5").max(1, "До 1")),
  instructions: z.preprocess((v) => v ?? "", z.string().max(5000, "До 5000 символов")),
  monthlyBudgetUsd: z.preprocess((v) => (v === undefined || v === "" ? 0 : v), z.coerce.number().min(0).max(100000)),
});

export async function saveAiBehaviour(form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const parsed = aiSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await setSetting("ai", parsed.data, {}, me.id);
  await audit(me.id, "settings.ai", "app_setting", "ai", { ...parsed.data, instructions: `${parsed.data.instructions.length} символов` });
  revalidatePath("/settings/ai");
  return { ok: true, message: "Настройки AI сохранены" };
}

export async function clearAiFeedback(): Promise<R> {
  const me = await requireRole("admin");
  await db.delete(aiFeedback);
  await audit(me.id, "ai.feedback.clear");
  revalidatePath("/settings/ai");
  return { ok: true, message: "История исправлений очищена" };
}

export async function getAiBehaviour() {
  await requireUser();
  return (await getSetting("ai")).value;
}
