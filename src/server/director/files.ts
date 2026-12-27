import { readFile, rm } from "node:fs/promises";
import { office, pdfText, LOCAL_TEXT_BYTES as max } from "../documents/local-text";
export { office } from "../documents/local-text";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { directorRecord as rec, directorChat as chat } from "@/db/schema";
import { sanitizeFilename, saveStream, storagePath } from "../documents/storage";
import { getSetting } from "@/lib/settings/store";
import { quotaProblem } from "../documents/quota";
import { enqueue } from "@/lib/queue";
import { access, admin, allowed, check } from "./access";
export async function extract(id: string) {
  const [r] = await db
    .select()
    .from(rec)
    .where(and(eq(rec.id, id), isNull(rec.deletedAt)));
  if (!r?.storageKey || r.kind !== "file") return;
  let body = "",
    status = "confirmed";
  try {
    const path = storagePath(r.storageKey);
    if (/\.pdf$/i.test(r.title))
      body = await pdfText(path);
    else if (/\.txt$/i.test(r.title)) body = new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path));
    else body = office(await readFile(path));
    body = body.replace(/\x00/g, "").trim();
    if (!body) status = "none";
    if (body.length > 1000000) {
      status = "large";
      body = "";
    }
  } catch {
    status = "failed";
    body = "";
  }
  await db
    .update(rec)
    .set({ body, status })
    .where(and(eq(rec.id, id), eq(rec.status, "pending"), isNull(rec.deletedAt)));
}
export async function queueExtract(id: string) {
  if(process.env.RURIK_INLINE_EXTRACT==="1"){ await extract(id); return; }
  try {
    await Promise.race([
      enqueue("director.extract", { id }, { jobId: "director-" + id + "-" + Date.now(), attempts: 2 }),
      new Promise((_, reject) => setTimeout(reject, 2500)),
    ]);
  } catch {
    await db
      .update(rec)
      .set({ status: "failed" })
      .where(and(eq(rec.id, id), eq(rec.status, "pending")));
  }
}
export async function upload(
  me: string,
  chatId: string,
  id: string,
  name: string,
  folder: string,
  stream: ReadableStream<Uint8Array>,
) {
  const title = sanitizeFilename(name);
  check(/\.(docx|xlsx|pdf|txt)$/i.test(title), "Поддерживаются PDF, DOCX, XLSX и TXT.");
  const permission = async (tx: import("./access").Tx) => {
    await admin(tx, me, true);
    const [row] = await tx
      .select()
      .from(chat)
      .where(and(eq(chat.id, chatId), eq(chat.createdBy, me), isNull(chat.deletedAt)));
    check(row);
    access(me, row.projectId, await allowed(tx, me, true), true);
    return row.projectId;
  };
  await db.transaction(permission);
  const settings = (await getSetting("documents")).value;
  const saved = await saveStream(stream, Math.min(max, settings.maxUploadMb * 1024 * 1024));
  try {
    const [{ used }] = await db
      .select({ used: sql<number>`coalesce(sum(size),0)::bigint` })
      .from(rec)
      .where(eq(rec.createdBy, me));
    const reason = await quotaProblem(me, saved.size + Number(used));
    check(!reason, reason ?? "Лимит файлов");
    await db.transaction(async (tx) => {
      const projectId = await permission(tx);
      const [old] = await tx
        .select()
        .from(rec)
        .where(
          and(
            eq(rec.kind, "file"),
            eq(rec.title, title),
            eq(rec.folder, folder),
            isNull(rec.deletedAt),
            projectId ? eq(rec.projectId, projectId) : and(isNull(rec.projectId), eq(rec.createdBy, me)),
            sql`status <> 'replaced'`,
          ),
        )
        .for("update");
      if (old) await tx.update(rec).set({ status: "replaced" }).where(eq(rec.id, old.id));
      await tx.insert(rec).values({
        id,
        createdBy: me,
        projectId,
        title,
        kind: "file",
        status: "pending",
        folder,
        version: (old?.version ?? 0) + 1,
        previous: old?.id,
        storageKey: saved.key,
        size: saved.size,
      });
    });
  } catch (e) {
    await rm(storagePath(saved.key), { force: true });
    throw e;
  }
  await queueExtract(id);
}
