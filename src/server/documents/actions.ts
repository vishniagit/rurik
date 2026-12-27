"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { document, folder } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { enqueue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";
import { clientInScope, documentInScope } from "@/server/scope";
import { fileDocument, hiddenFolderIds, isRestricted, timelineTitle, touchesRestriction } from "./folders";
import { targetProblem } from "./location";
import { purgeDocument } from "./trash";
import { requestDocumentProcessing } from "./service";

type R = { ok: boolean; error?: string; message?: string };
const uuid = z.uuid();

const rv = () => { revalidatePath("/documents"); revalidatePath("/clients", "layout"); };

const NO_FOLDER = { ok: false, error: "Нет доступа к этой папке" } as const;
const SYSTEM_FOLDER = { ok: false, error: "Папки клиентов ведёт система: имя берётся из карточки клиента" } as const;

/** A folder the person may see; null otherwise. */
async function visibleFolder(me: { id: string; role: string }, rawId: string) {
  // The database ignores letter case, the comparison below does not.
  const id = String(rawId).toLowerCase();
  if (!uuid.safeParse(id).success || (await hiddenFolderIds(me)).includes(id)) return null;
  const [f] = await db.select().from(folder).where(eq(folder.id, id));
  return f && (await clientInScope(me, f.clientId)) ? f : null;
}

export async function createFolder(name: string, parentId?: string | null): Promise<R> {
  const me = await requireWriter();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  if (parentId) {
    const parent = await visibleFolder(me, parentId);
    if (!parent) return NO_FOLDER;
    if (parent.kind !== "custom") return SYSTEM_FOLDER;
  }
  await db.insert(folder).values({ name: n, parentId: parentId ?? null, createdBy: me.id });
  rv();
  return { ok: true, message: "Папка создана" };
}

export async function renameFolder(id: string, name: string): Promise<R> {
  const me = await requireWriter();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  const f = await visibleFolder(me, id);
  if (!f) return NO_FOLDER;
  if (f.kind !== "custom") return SYSTEM_FOLDER;
  await db.update(folder).set({ name: n }).where(eq(folder.id, f.id));
  rv();
  return { ok: true };
}

export async function deleteFolder(id: string): Promise<R> {
  const me = await requireWriter();
  const f = await visibleFolder(me, id);
  if (!f) return NO_FOLDER;
  if (f.kind !== "custom") return SYSTEM_FOLDER;
  // Deleting a closed folder would show its files to everyone.
  if (me.role !== "admin" && (await touchesRestriction(f.id))) return { ok: false, error: "Папку с ограниченным доступом удаляет администратор" };
  await db.delete(folder).where(eq(folder.id, f.id));
  await audit(me.id, "folder.delete", "folder", f.id, { name: f.name });
  rv();
  return { ok: true, message: "Папка удалена, файлы остались в «Без папки»" };
}

export async function setFolderAccess(id: string, access: string, userIds: string[]): Promise<R> {
  const me = await requireRole("admin");
  const p = z.object({ id: z.uuid(), access: z.enum(["all", "admins", "users"]), userIds: z.array(z.string().max(64)).max(500) }).safeParse({ id, access, userIds });
  if (!p.success) return { ok: false, error: "Проверьте выбор" };
  if (p.data.access === "users" && !p.data.userIds.length) return { ok: false, error: "Отметьте хотя бы одного сотрудника" };
  await db.update(folder).set({ access: p.data.access, accessUserIds: p.data.access === "users" ? p.data.userIds : [] }).where(eq(folder.id, p.data.id));
  await audit(me.id, "folder.access", "folder", id, { access, userIds });
  rv();
  return { ok: true, message: "Доступ к папке сохранён" };
}

export async function updateDocument(id: string, patch: { title?: string; folderId?: string | null; clientId?: string | null; tags?: string[] }): Promise<R> {
  const me = await requireWriter();
  if (patch.clientId && !(await clientInScope(me, patch.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому файлу" };
  const [d] = await db.select({ title: document.title, clientId: document.clientId, folderId: document.folderId }).from(document).where(eq(document.id, uuid.parse(id)));
  if (!d) return { ok: false, error: "Документ не найден" };
  const moves = patch.folderId !== undefined || (patch.clientId !== undefined && (patch.clientId || null) !== d.clientId);
  if (moves && me.role !== "admin" && (await isRestricted(d.folderId))) return { ok: false, error: "Файл в закрытой папке: переносить его может администратор" };
  const set: Partial<typeof document.$inferInsert> = {};
  if (patch.title !== undefined) {
    const t = patch.title.trim();
    if (!t || t.length > 300) return { ok: false, error: "Название — до 300 символов" };
    set.title = t;
  }
  if (patch.folderId !== undefined) {
    if (patch.folderId) {
      const f = await visibleFolder(me, patch.folderId);
      if (!f) return NO_FOLDER;
      set.folderId = f.id;
      // Moving into a client's folder means it is that client's file.
      if (f.clientId && patch.clientId !== undefined && patch.clientId !== f.clientId) return NO_FOLDER;
      if (f.clientId) set.clientId = f.clientId;
    } else set.folderId = null;
  }
  if (patch.tags !== undefined) set.tags = patch.tags.map((t) => t.trim()).filter(Boolean).slice(0, 20);
  if (patch.clientId !== undefined) set.clientId = patch.clientId ? uuid.parse(patch.clientId) : null;
  if (set.clientId !== undefined && set.clientId !== d.clientId) {
    Object.assign(set, { suggestedClientId: null, linkedBy: null, linkReason: null, dealId: null, consultationId: null });
    if (set.clientId) await logActivity({ clientId: set.clientId, type: "document_added", summary: await timelineTitle(set.folderId ?? d.folderId, d.title), refType: "document", refId: id, actorId: me.id });
  }
  await db.update(document).set(set).where(eq(document.id, id));
  // Changing the client moves the file to the right folder; choosing a folder is left as chosen.
  if (patch.clientId !== undefined && patch.folderId === undefined) await fileDocument(id);
  rv();
  revalidatePath(`/documents/${id}`);
  return { ok: true, message: "Сохранено" };
}

/** «Да, это его файл» / «нет» on a suggested client. */
export async function answerSuggestion(id: string, accept: boolean): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому файлу" };
  const [d] = await db.select({ suggested: document.suggestedClientId, clientId: document.clientId }).from(document).where(and(eq(document.id, uuid.parse(id)), isNull(document.deletedAt)));
  if (!d?.suggested || d.clientId) return { ok: false, error: "Подсказка уже неактуальна" };
  if (!accept) {
    await db.update(document).set({ suggestedClientId: null, linkReason: null }).where(eq(document.id, id));
    rv();
    revalidatePath(`/documents/${id}`);
    return { ok: true, message: "Подсказка убрана" };
  }
  const r = await updateDocument(id, { clientId: d.suggested });
  return r.ok ? { ok: true, message: "Файл привязан к клиенту" } : r;
}

/** Look at the file again (after adding the client, or after a Claude key appeared). */
export async function findDocumentClient(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому файлу" };
  await enqueue("document.link", { documentId: uuid.parse(id) }, { jobId: `link-${id}-${Date.now()}` });
  await db.update(document).set({ analyzedAt: null }).where(eq(document.id, id));
  return { ok: true, message: "Ищу клиента — обновите страницу через несколько секунд" };
}

export async function deleteDocument(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому файлу" };
  const [d] = await db.update(document).set({ deletedAt: new Date() }).where(eq(document.id, uuid.parse(id))).returning({ title: document.title });
  await audit(me.id, "document.delete", "document", id, { title: d?.title });
  rv();
  return { ok: true, message: "Документ в корзине" };
}

export async function restoreDocument(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому файлу" };
  await db.update(document).set({ deletedAt: null }).where(eq(document.id, uuid.parse(id)));
  await audit(me.id, "document.restore", "document", id);
  rv();
  revalidatePath("/documents/trash");
  return { ok: true, message: "Документ восстановлен" };
}

/** Delete from the trash for good; `id` null empties it. */
export async function purgeFromTrash(id: string | null): Promise<R> {
  const me = await requireRole("admin");
  const ids = id ? [uuid.parse(id)] : (await db.select({ id: document.id }).from(document).where(isNotNull(document.deletedAt)).limit(2000)).map((x) => x.id);
  let n = 0;
  for (const x of ids) if (await purgeDocument(x)) n++;
  await audit(me.id, "document.purge", "document", id ?? undefined, { count: n });
  revalidatePath("/documents/trash");
  const kept = ids.length - n;
  return { ok: true, message: `Удалено окончательно: ${n}${kept ? `. Оставлено: ${kept} (счета и акты не удаляются)` : ""}` };
}

export async function reprocessDocument(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await documentInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [doc] = await db.update(document).set({textStatus:"pending"})
    .where(and(eq(document.id,uuid.parse(id)),isNull(document.deletedAt))).returning({version:document.version});
  if (!doc) return {ok:false,error:"Документ недоступен"};
  const result = await requestDocumentProcessing(id,doc.version);
  revalidatePath(`/documents/${id}`);
  if (result === "failed") return {ok:false,error:"Не удалось обработать файл. Попробуйте ещё раз позже."};
  if (result === "changed") return {ok:false,error:"Версия документа изменилась. Обновите страницу."};
  if (result === "none") return {ok:false,error:"Текст не извлечён. Для сканов требуется сервер распознавания."};
  if (result === "done") return {ok:true,message:"Текст обновлён"};
  return { ok: true, message: "Отправлено на распознавание" };
}

const flag = z.preprocess((v) => v === "on" || v === "true", z.boolean());
const docSettingsSchema = z.object({
  maxUploadMb: z.coerce.number().int().min(1, "От 1 МБ").max(4096, "До 4096 МБ"),
  ocrEnabled: flag,
  ocrLangs: z.enum(["rus+eng", "rus", "eng"]),
});
const filingSchema = z.object({
  autoLink: z.boolean(), summaries: z.boolean(), autoLinkConfidence: z.number().min(0.5).max(1),
  categories: z.array(z.string().trim().min(1).max(60)).min(1, "Нужна хотя бы одна подпапка").max(20),
});
const limitsSchema = z.object({
  userQuotaMb: z.number().int().min(0).max(10_000_000), totalQuotaGb: z.number().int().min(0).max(1_000_000), trashDays: z.number().int().min(0).max(3650),
  quotas: z.record(z.string().max(64), z.number().int().min(0).max(10_000_000)),
});

async function save(userId: string, values: Record<string, unknown>) {
  await setSetting("documents", values, {}, userId);
  await audit(userId, "settings.documents", "app_setting", "documents", values);
  revalidatePath("/settings/documents");
}

export async function saveDocumentSettings(form: FormData): Promise<R & { fieldErrors?: Record<string, string> }> {
  const me = await requireRole("admin");
  const parsed = docSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await save(me.id, parsed.data);
  return { ok: true, message: "Настройки документов сохранены" };
}

export async function saveFilingSettings(input: unknown): Promise<R> {
  const me = await requireRole("admin");
  const p = filingSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Проверьте настройки" };
  await save(me.id, { ...p.data, categories: [...new Set(p.data.categories)] });
  return { ok: true, message: "Настройки раскладки сохранены" };
}

export async function saveStorageLimits(input: unknown): Promise<R> {
  const me = await requireRole("admin");
  const p = limitsSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Лимиты — целые числа, 0 значит «без ограничения»" };
  await save(me.id, p.data);
  return { ok: true, message: "Лимиты и срок корзины сохранены" };
}

export async function startStorageMove(path: string): Promise<R> {
  const me = await requireRole("admin");
  if ((await getSetting("storageMove")).value.state === "running") return { ok: false, error: "Перенос уже идёт" };
  const problem = await targetProblem(String(path ?? ""));
  if (problem) return { ok: false, error: problem };
  const target = path.trim();
  await setSetting("storageMove", { state: "running", target, message: "Ожидает запуска…", at: new Date().toISOString() }, {}, me.id);
  await enqueue("storage.move", { target }, { attempts: 1 });
  await audit(me.id, "storage.move", "app_setting", "storageMove", { target });
  revalidatePath("/settings/documents");
  return { ok: true, message: "Перенос начат" };
}

/** Link every file that has no client yet (after turning it on, or importing clients). */
export async function findClientsForAll(): Promise<R> {
  await requireRole("admin");
  const rows = await db.select({ id: document.id }).from(document).where(and(isNull(document.clientId), isNull(document.deletedAt))).limit(500);
  for (const r of rows) {
    await db.update(document).set({ analyzedAt: null }).where(eq(document.id, r.id));
    await enqueue("document.link", { documentId: r.id }, { jobId: `link-${r.id}-${Date.now()}` });
  }
  await enqueue("documents.sync", {}, { jobId: `sync-${Date.now()}` });
  return { ok: true, message: `Поставлено в очередь: ${rows.length}` };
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
  // «Входящие» and its summary are seen by everyone.
  if (await isRestricted(d.folderId)) return { ok: false, error: "Файл в закрытой папке во «Входящие» не отправляется" };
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
