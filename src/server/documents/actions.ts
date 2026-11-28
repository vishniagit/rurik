"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { document, folder } from "@/db/schema";
import { requireRole, requireUser } from "@/lib/auth/session";
import { enqueue } from "@/lib/queue";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string };
const uuid = z.uuid();

const rv = () => { revalidatePath("/documents"); revalidatePath("/clients", "layout"); };

export async function createFolder(name: string, parentId?: string | null): Promise<R> {
  const me = await requireUser();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  await db.insert(folder).values({ name: n, parentId: parentId ?? null, createdBy: me.id });
  rv();
  return { ok: true, message: "Папка создана" };
}

export async function renameFolder(id: string, name: string): Promise<R> {
  await requireUser();
  const n = name.trim();
  if (!n || n.length > 80) return { ok: false, error: "Название папки — до 80 символов" };
  await db.update(folder).set({ name: n }).where(eq(folder.id, uuid.parse(id)));
  rv();
  return { ok: true };
}

export async function deleteFolder(id: string): Promise<R> {
  const me = await requireUser();
  await db.update(document).set({ folderId: null }).where(eq(document.folderId, uuid.parse(id)));
  await db.delete(folder).where(eq(folder.id, id));
  await audit(me.id, "folder.delete", "folder", id);
  rv();
  return { ok: true, message: "Папка удалена, файлы остались в «Без папки»" };
}

export async function updateDocument(id: string, patch: { title?: string; folderId?: string | null; clientId?: string | null; tags?: string[] }): Promise<R> {
  const me = await requireUser();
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
  const me = await requireUser();
  const [d] = await db.update(document).set({ deletedAt: new Date() }).where(eq(document.id, uuid.parse(id))).returning({ title: document.title });
  await audit(me.id, "document.delete", "document", id, { title: d?.title });
  rv();
  return { ok: true, message: "Документ удалён" };
}

export async function reprocessDocument(id: string): Promise<R> {
  await requireUser();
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
  const me = await requireUser();
  const [d] = await db.select().from(document).where(eq(document.id, uuid.parse(id)));
  if (!d) return { ok: false, error: "Документ не найден" };
  const { createInboxItem } = await import("@/server/inbox/create");
  const itemId = await createInboxItem({ source: "document", sourceRef: d.id, title: d.title, body: "", fromLabel: me.name, userId: me.id, documentIds: [d.id], clientId: d.clientId });
  revalidatePath("/inbox", "layout");
  return { ok: true, itemId, message: "Документ отправлен на разбор" };
}
