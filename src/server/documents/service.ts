import { rm } from "node:fs/promises";
import { and, eq, max } from "drizzle-orm";
import { db } from "@/db";
import { document, documentVersion } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { enqueue } from "@/lib/queue";
import { logActivity } from "@/server/activity";
import { categoryFor, ensureCategory, timelineTitle } from "./folders";
import { quotaProblem } from "./quota";
import { guessMime, sanitizeFilename, saveStream, storagePath } from "./storage";

export class UploadError extends Error {}

export async function maxUploadBytes() {
  return (await getSetting("documents")).value.maxUploadMb * 1024 * 1024;
}

/** Store a new document (or a new version of `documentId`) from a stream and queue processing. */
export async function storeDocument(input: {
  stream: ReadableStream<Uint8Array> | NodeJS.ReadableStream; filename: string; mime?: string | null; userId: string | null;
  documentId?: string | null; folderId?: string | null; clientId?: string | null; dealId?: string | null; consultationId?: string | null; title?: string | null;
  /** Files the system itself makes (invoices): no person's limit applies and there is nothing to find out about them. */
  exemptQuota?: boolean;
  source?: "upload" | "email" | "telegram"; sourceRef?: string | null;
}) {
  const filename = sanitizeFilename(input.filename);
  const mime = guessMime(filename, input.mime);
  let saved;
  try {
    saved = await saveStream(input.stream, await maxUploadBytes());
  } catch (e) {
    if ((e as Error).message === "TOO_LARGE") throw new UploadError("Файл больше разрешённого размера (Настройки → Документы)");
    if ((e as Error).message === "STORAGE_OFFLINE") throw new UploadError("Хранилище файлов недоступно: проверьте, подключён ли диск (Настройки → Документы)");
    throw e;
  }
  if (input.userId && !input.exemptQuota) {
    const problem = await quotaProblem(input.userId, saved.size);
    if (problem) {
      await rm(storagePath(saved.key), { force: true });
      throw new UploadError(problem);
    }
  }
  // A file of a known client goes into that client's folder at once, so the folder's access rights hold from the start.
  let folderId = input.folderId ?? null;
  if (!input.documentId && !folderId && input.clientId) {
    const category = await categoryFor({ id: "", title: input.title?.trim() || filename, category: null, consultationId: input.consultationId ?? null, contract: null, source: input.source ?? "upload" });
    folderId = await ensureCategory(input.clientId, category);
  }
  const shown = await timelineTitle(folderId, input.title?.trim() || filename);
  const docId = await db.transaction(async (tx) => {
    if (input.documentId) {
      const [{ v }] = await tx.select({ v: max(documentVersion.version) }).from(documentVersion).where(eq(documentVersion.documentId, input.documentId));
      const version = (v ?? 0) + 1;
      await tx.insert(documentVersion).values({ documentId: input.documentId, version, filename, mime, size: saved.size, sha256: saved.sha256, storageKey: saved.key, createdBy: input.userId });
      await tx.update(document).set({ version, mime, size: saved.size, textStatus: "pending", hasThumb: 0, hasPreview: 0, analyzedAt: input.exemptQuota ? new Date() : null }).where(eq(document.id, input.documentId));
      return input.documentId;
    }
    const [doc] = await tx.insert(document).values({
      title: input.title?.trim() || filename, mime, size: saved.size, folderId, analyzedAt: input.exemptQuota ? new Date() : null, clientId: input.clientId ?? null,
      dealId: input.dealId ?? null, consultationId: input.consultationId ?? null, source: input.source ?? "upload", sourceRef: input.sourceRef ?? null, createdBy: input.userId,
    }).returning({ id: document.id });
    await tx.insert(documentVersion).values({ documentId: doc.id, version: 1, filename, mime, size: saved.size, sha256: saved.sha256, storageKey: saved.key, createdBy: input.userId });
    if (input.clientId) {
      await logActivity({ clientId: input.clientId, dealId: input.dealId, type: "document_added", summary: shown, refType: "document", refId: doc.id, actorId: input.userId }, tx);
    }
    return doc.id;
  });
  await enqueue("document.process", { documentId: docId }, { jobId: `doc-${docId}-${Date.now()}` }).catch((e) => console.error("enqueue failed", e));
  return docId;
}

export async function latestVersion(documentId: string) {
  const [d] = await db.select().from(document).where(eq(document.id, documentId));
  if (!d || d.deletedAt) return null;
  const [v] = await db.select().from(documentVersion).where(and(eq(documentVersion.documentId, documentId), eq(documentVersion.version, d.version)));
  return v ? { doc: d, version: v } : null;
}
