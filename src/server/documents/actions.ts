"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { document, folder } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { enqueue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";
import { clientInScope, documentInScope } from "@/server/scope";

type R = { ok: boolean; error?: string; message?: string };
const uuid = z.uuid();

const rv = () => { revalidatePath("/documents"); revalidatePath("/clients", "layout"); };

export async function createFolder(name: string, parentId?: string | null): Promise<R> {
  const me = await requireWriter();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  await db.insert(folder).values({ name: n, parentId: parentId ?? null, createdBy: me.id });
  rv();
  return { ok: true, message: "Папка создана" };
}

export async function renameFolder(id: string, name: string): Promise<R> {
  await requireWriter();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  await db.update(folder).set({ name: n }).where(eq(folder.id, uuid.parse(id)));
  rv();
  return { ok: true };
}

export async function deleteFolder(id: string): Promise<R> {
  const me = await requireWriter();
  await db.update(document).set({ folderId: null }).where(eq(document.folderId, uuid.parse(id)));
  await db.delete(folder).where(eq(folder.id, id));
  await audit(me.id, "folder.delete", "folder", id);
  rv();
  return { ok: true, message: "Папка удалена, файлы остались в «Без папки»" };
}

export async function updateDocument(id: string, patch: { title?: string; folderId?: string | null; clientId?: string | null; tags?: string[] }): Promise<R> {
  if (patch.clientId) {
    const who = await requireWriter();
    if (!(await clientInScope(who, patch.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  }
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const set: Partial<typeof document.$inferInsert> = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t || t.length > 300) return { ok: false, error: "Название — до 300 символов" };
    set.title = t;
  }
  if (patch.folderId !== undefined) set.folderId = patch.folderId ? uuid.parse(patch.folderId) : null;
  if (patch.tags !== undefined) set.tags = patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 20);
  if (patch.clientId !== undefined) {
    set.clientId = patch.clientId ? uuid.parse(patch.clientId) : null;
    if (set.clientId) {
      const [d] = await db.select({ title: document.title, clientId: document.clientId }).from(document).where(eq(document.id, id));
      if (d && d.clientId !== set.clientId) await logActivity({ clientId: set.clientId, type: "document_added", summary: d.title, refType: "document", refId: id, actorId: me.id });
    }
  }
  await db.update(document).set(set).where(eq(document.id, uuid.parse(id)));
  rv();
  revalidatePath(`/documents/${id}`);
  return { ok: true, message: "Сохранено" };
}

export async function deleteDocument(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [d] = await db.update(document).set({ deletedAt: new Date() }).where(eq(document.id, uuid.parse(id))).returning({ title: document.title });
  await audit(me.id, "document.delete", "document", id, { title: d?.title });
  rv();
  return { ok: true, message: "Документ удалён" };
}

export async function reprocessDocument(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await db.update(document).set({ textStatus: "pending" }).where(eq(document.id, uuid.parse(id)));
  await enqueue("document.process", { documentId: id }, { jobId: `doc-${id}-${Date.now()}` });
  revalidatePath(`/documents/${id}`);
  return { ok: true, message: "Отправлено на распознавание" };
}

const docSettingsSchema = z.object({
  maxUploadMb: z.coerce.number().int().min(1, "От 1 МБ").max(4096, "До 4096 МБ"),
  ocrEnabled: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  ocrLangs: z.enum(["rus+eng", "rus", "eng"]),
});

export async function saveDocumentSettings(form: FormData): Promise<R & { fieldErrors?: Record<string, string> }> {
  const me = await requireRole("admin");
  const parsed = docSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await setSetting("documents", parsed.data, {}, me.id);
  await audit(me.id, "settings.documents", "app_setting", "documents", parsed.data);
  revalidatePath("/settings/documents");
  return { ok: true, message: "Настройки документов сохранены" };
}

export async function getDocumentSettings() {
  await requireUser();
  return (await getSetting("documents")).value;
}

export async function sendDocumentToInbox(id: string): Promise<R & { itemId?: string }> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [d] = await db.select().from(document).where(eq(document.id, uuid.parse(id)));
  if (!d) return { ok: false, error: "Документ не найден" };
  const { createInboxItem } = await import("@/server/inbox/create");
  const itemId = await createInboxItem({ source: "document", sourceRef: d.id, title: d.title, body: "", fromLabel: me.name, userId: me.id, documentIds: [d.id], clientId: d.clientId });
  revalidatePath("/inbox", "layout");
  return { ok: true, itemId, message: "Документ отправлен на разбор" };
}

const realDate = (s: string) => { const d = new Date(`${s}T12:00:00Z`); return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s; };
const termsSchema = z.object({
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(realDate, "Нет такой даты").nullable(),
  autoRenewal: z.boolean(),
  noticeDays: z.number().int().min(0).max(400).nullable(),
  amount: z.number().min(0).max(1e13).nullable(),
});

/** Set contract terms by hand (they then win over what Claude found). `null` removes the document from contracts. */
export async function saveContractTerms(id: string, input: unknown): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [d] = await db.select({ contract: document.contract, clientId: document.clientId, title: document.title }).from(document).where(and(eq(document.id, id), isNull(document.deletedAt)));
  if (!d) return { ok: false, error: "Документ не найден" };
  if (input === null) {
    await db.update(document).set({ contract: null, contractEnd: null, contractRemindedAt: null }).where(eq(document.id, id));
    revalidatePath(`/documents/${id}`);
    return { ok: true, message: "Документ больше не считается договором" };
  }
  const parsed = termsSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Проверьте дату и числа" };
  const prev = d.contract;
  const terms = {
    number: prev?.number ?? null, signedOn: prev?.signedOn ?? null, counterparty: prev?.counterparty ?? null, counterpartyInn: prev?.counterpartyInn ?? null,
    subject: prev?.subject ?? null, ...parsed.data, source: "manual" as const, checkedAt: new Date().toISOString(),
  };
  // Reminders restart only when the end date really changes.
  const endChanged = (prev?.endsOn ?? null) !== terms.endsOn;
  await db.update(document).set({ contract: terms, contractEnd: terms.endsOn, ...(endChanged ? { contractRemindedAt: null } : {}) }).where(eq(document.id, id));
  if (d.clientId && terms.endsOn && endChanged) await logActivity({ clientId: d.clientId, type: "contract_terms", summary: `Договор «${d.title}» действует до ${terms.endsOn.split("-").reverse().join(".")}`, refType: "document", refId: id, actorId: me.id });
  revalidatePath(`/documents/${id}`);
  return { ok: true, message: "Условия договора сохранены" };
}

export async function analyzeContractNow(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const ai = await getSetting("ai");
  if (!ai.secret.apiKey || !ai.value.enabled) return { ok: false, error: "AI не подключён" };
  const { analyzeContract } = await import("./contracts");
  try {
    const r = await analyzeContract(id, { force: true });
    revalidatePath(`/documents/${id}`);
    if ("contract" in r && r.contract === false) return { ok: false, error: "Claude считает, что это не договор" };
    if ("skipped" in r) return { ok: false, error: r.skipped === "no text" ? "В документе нет распознанного текста" : "Не получилось" };
    return { ok: true, message: r.endsOn ? `Действует до ${r.endsOn.split("-").reverse().join(".")}` : "Срок окончания в тексте не найден" };
  } catch (e) {
    return { ok: false, error: `Не удалось: ${(e as Error).message.slice(0, 200)}` };
  }
}
