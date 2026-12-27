import { rm } from "node:fs/promises";
import { and, eq, isNull, max } from "drizzle-orm";
import { db } from "@/db";
import { billingDoc, document, documentVersion } from "@/db/schema";
import { filingForNewVersion } from "@/lib/crm/filing";
import { getSetting } from "@/lib/settings/store";
import { enqueue } from "@/lib/queue";
import { logActivity } from "@/server/activity";
import { categoryFor, ensureCategory, hiddenFolderIds, timelineTitle } from "./folders";
import { quotaProblem } from "./quota";
import { guessMime, sanitizeFilename, saveStream, storagePath } from "./storage";

export class UploadError extends Error {
  constructor(message: string, readonly status = 413) { super(message); }
}

export async function maxUploadBytes() {
  return (await getSetting("documents")).value.maxUploadMb * 1024 * 1024;
}

/** Store a new document (or a new version of `documentId`) from a stream and queue processing. */
export async function storeDocument(input: {
  stream: ReadableStream<Uint8Array> | NodeJS.ReadableStream; filename: string; mime?: string | null; userId: string | null;
  documentId?: string | null; folderId?: string | null; clientId?: string | null; dealId?: string | null; consultationId?: string | null; title?: string | null;
  /** Files the system itself makes (invoices): no person's limit applies and there is nothing to find out about them. */
  exemptQuota?: boolean;
  uploader?: { id: string; role: string };
  source?: "upload" | "email" | "telegram"; sourceRef?: string | null;
}) {
  const filename = sanitizeFilename(input.filename);
  const mime = guessMime(filename, input.mime);
  let saved: Awaited<ReturnType<typeof saveStream>>;
  try {
    saved = await saveStream(input.stream, await maxUploadBytes());
  } catch (e) {
    if ((e as Error).message === "TOO_LARGE") throw new UploadError("Файл больше разрешённого размера (Настройки → Документы)");
    if ((e as Error).message === "STORAGE_OFFLINE") throw new UploadError("Хранилище файлов недоступно. Проверьте подключение диска в настройках документов.", 503);
    throw e;
  }
  const persist = async () => {
    if (input.userId && !input.exemptQuota) {
      const problem = await quotaProblem(input.userId, saved.size);
      if (problem) throw new UploadError(problem);
    }
    // Check the actual destination, including folders selected automatically from the filename.
    let folderId = input.folderId ?? null;
    if (!input.documentId && !folderId && input.clientId) {
      const category = await categoryFor({ id: "", title: input.title?.trim() || filename, category: null, consultationId: input.consultationId ?? null, contract: null, source: input.source ?? "upload" });
      folderId = await ensureCategory(input.clientId, category);
      if (!folderId) throw new UploadError("Не удалось определить папку контрагента", 409);
    }
    const hidden = input.uploader ? await hiddenFolderIds(input.uploader) : [];
    if (folderId && hidden.includes(folderId)) throw new UploadError("Нет доступа к этой папке", 403);
    const shown = await timelineTitle(folderId, input.title?.trim() || filename);
    return db.transaction(async (tx) => {
      if (input.documentId) {
        // Serialize version allocation with uploads and register edits for this file.
        const [current] = await tx.select({ filing: document.filing, contract: document.contract, folderId: document.folderId })
          .from(document).where(and(eq(document.id, input.documentId), isNull(document.deletedAt))).for("update");
        if (!current || (current.folderId && hidden.includes(current.folderId))) throw new UploadError("Документ недоступен", 404);
        const [{ v }] = await tx.select({ v: max(documentVersion.version) }).from(documentVersion).where(eq(documentVersion.documentId, input.documentId));
        const version = (v ?? 0) + 1;
        await tx.insert(documentVersion).values({ documentId: input.documentId, version, filename, mime, size: saved.size, sha256: saved.sha256, storageKey: saved.key, createdBy: input.userId });
        await tx.update(document).set({
          version, mime, size: saved.size, textStatus: "pending", hasThumb: 0, hasPreview: 0,
          textContent: null, summary: null, pages: null, suggestedClientId: null, linkReason: null, linkedBy: null,
          analyzedAt: input.exemptQuota ? new Date() : null,
          filing: filingForNewVersion(current.filing, current.contract ? "contract" : "other", "inbox"),
        }).where(eq(document.id, input.documentId));
        // Issued documents keep their separate register entry and financial ledger.
        const bills = await tx.select({ id: billingDoc.id, kind: billingDoc.kind, filing: billingDoc.filing })
          .from(billingDoc).where(and(eq(billingDoc.documentId, input.documentId), isNull(billingDoc.deletedAt))).for("update");
        for (const bill of bills) {
          await tx.update(billingDoc).set({ filing: filingForNewVersion(bill.filing, bill.kind, "processing") })
            .where(eq(billingDoc.id, bill.id));
        }
        return {id:input.documentId, version};
      }
      const [doc] = await tx.insert(document).values({
        title: input.title?.trim() || filename, mime, size: saved.size, folderId, analyzedAt: input.exemptQuota ? new Date() : null, clientId: input.clientId ?? null,
        dealId: input.dealId ?? null, consultationId: input.consultationId ?? null, source: input.source ?? "upload", sourceRef: input.sourceRef ?? null, createdBy: input.userId,
      }).returning({ id: document.id });
      await tx.insert(documentVersion).values({ documentId: doc.id, version: 1, filename, mime, size: saved.size, sha256: saved.sha256, storageKey: saved.key, createdBy: input.userId });
      if (input.clientId) {
        await logActivity({ clientId: input.clientId, dealId: input.dealId, type: "document_added", summary: shown, refType: "document", refId: doc.id, actorId: input.userId }, tx);
      }
      return {id:doc.id, version:1};
    });
  };
  const stored = await persist().catch(async (err) => {
    await rm(storagePath(saved.key), { force: true }).catch(e => console.error("upload cleanup failed", e));
    throw err;
  });
  await requestDocumentProcessing(stored.id, stored.version);
  return stored.id;
}

/** Successful storage and successful extraction are separate events. Never update a newer revision. */
export async function requestDocumentProcessing(id: string, version: number) {
  const current = and(eq(document.id,id), eq(document.version,version), isNull(document.deletedAt));
  try {
    if (process.env.RURIK_PORTABLE === "1" && process.env.RURIK_INLINE_EXTRACT === "1") {
      const {portableText} = await import("./local-text");
      const [file] = await db.select().from(documentVersion)
        .where(and(eq(documentVersion.documentId,id),eq(documentVersion.version,version)));
      if (!file) throw new Error("Нет версии файла");
      const textContent = await portableText(storagePath(file.storageKey), file);
      const [changed] = await db.update(document).set({textContent, textStatus:textContent?"done":"none"})
        .where(current).returning({id:document.id});
      return !changed ? "changed" : textContent ? "done" : "none";
    }
    await enqueue("document.process", {documentId:id}, {jobId:`doc-${id}-${Date.now()}`});
    return "queued";
  } catch {
    // A queue outage must not leave the interface permanently waiting or trigger a duplicate upload.
    await db.update(document).set({textStatus:"failed"}).where(and(current,eq(document.textStatus,"pending")))
      .catch(() => console.error("Не удалось обновить статус обработки документа", id, version));
    console.warn("Не удалось обработать документ", id, version);
    return "failed";
  }
}

export async function latestVersion(documentId: string) {
  const [d] = await db.select().from(document).where(eq(document.id, documentId));
  if (!d || d.deletedAt) return null;
  const [v] = await db.select().from(documentVersion).where(and(eq(documentVersion.documentId, documentId), eq(documentVersion.version, d.version)));
  return v ? { doc: d, version: v } : null;
}
