import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, rm } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { directorRecord as rec, directorChat as chat } from "@/db/schema";
import { sanitizeFilename, saveStream, storagePath } from "../documents/storage";
import { getSetting } from "@/lib/settings/store";
import { quotaProblem } from "../documents/quota";
import { enqueue } from "@/lib/queue";
import { access, admin, allowed, check } from "./access";
const run = promisify(execFile);
const max = 24 * 1024 * 1024;
const decode = (s: string) =>
  s
    .replace(/<[^>]*>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
// Read only the XML parts we need. Bound decompression before parsing, never extract paths or run macros.
export function office(buf: Buffer) {
  const end = buf.lastIndexOf(Buffer.from([80, 75, 5, 6]));
  check(end >= 0);
  let pos = buf.readUInt32LE(end + 16),
    remaining = max;
  const entries = new Map<string, string>();
  for (let n = 0; n < buf.readUInt16LE(end + 10); n++) {
    check(buf.readUInt32LE(pos) === 0x02014b50);
    const len = buf.readUInt16LE(pos + 28),
      name = buf.toString("utf8", pos + 46, pos + 46 + len);
    if (/^(word\/document|xl\/(?:workbook|sharedStrings|worksheets\/sheet\d+))\.xml$/.test(name)) {
      const start = buf.readUInt32LE(pos + 42),
        offset = start + 30 + buf.readUInt16LE(start + 26) + buf.readUInt16LE(start + 28);
      const data = buf.subarray(offset, offset + buf.readUInt32LE(pos + 20));
      const xml = buf.readUInt16LE(pos + 10) === 8 ? inflateRawSync(data, { maxOutputLength: remaining }) : data;
      remaining -= xml.length;
      check(remaining >= 0);
      entries.set(name, xml.toString("utf8"));
    }
    pos += 46 + len + buf.readUInt16LE(pos + 30) + buf.readUInt16LE(pos + 32);
  }
  const doc = entries.get("word/document.xml");
  if (doc)
    return decode(
      doc
        .replace(/<\/w:tc>/g, "\t")
        .replace(/<\/w:tr>/g, "\n")
        .replace(/<\/w:p>(?!\s*<\/w:tc>)/g, "\n")
        .replace(/<w:tab\s*\/>/g, "\t"),
    );
  const strings = Array.from(
    (entries.get("xl/sharedStrings.xml") || "").matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g),
    (m) => decode(m[1]),
  );
  const sheets = Array.from((entries.get("xl/workbook.xml") || "").matchAll(/<sheet\s[^>]*?name="([^"]+)"/g), (m) =>
    decode(m[1]),
  );
  const out: string[] = [];
  let total = 0;
  for (const [name, xml] of entries) {
    const index = /sheet(\d+)\.xml$/.exec(name);
    if (!index) continue;
    const sheet = sheets[Number(index[1]) - 1] ?? "Лист " + index[1];
    for (const match of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = Array.from(match[1].matchAll(/<c\b([^>]*?)>([\s\S]*?)<\/c>/g), (m) => {
        const ref = /\br="([A-Z]+\d+)"/.exec(m[1])?.[1];
        const v = /<v>(.*?)<\/v>/.exec(m[2])?.[1] ?? decode(m[2]);
        return { ref, v: /\bt="s"/.test(m[1]) ? (strings[Number(v)] ?? "") : decode(v) };
      });
      if (!cells.length) continue;
      const line = "[" + sheet + "!" + cells[0].ref + ":" + cells.at(-1)?.ref + "] " + cells.map((c) => c.v).join("\t");
      total += line.length;
      check(total < 2000000);
      out.push(line);
    }
  }
  return out.join("\n");
}
// The Windows portable build can have a local Python runtime with pypdf but no Poppler.
// Do not retry malformed, encrypted or oversized files with a second parser.
async function pdfText(path: string) {
  const limits = { timeout: 45000, maxBuffer: 6000000, windowsHide: true };
  try {
    return (await run("pdftotext", ["-layout", "-enc", "UTF-8", path, "-"], limits)).stdout;
  } catch (error) {
    const python = process.env.RURIK_PDF_PYTHON;
    if (!python || (error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    const script = [
      "import sys, pypdf",
      "doc = pypdf.PdfReader(sys.argv[1])",
      "if len(doc.pages) > 500: raise ValueError('Too many pages')",
      "for i, page in enumerate(doc.pages):",
      "    if i: sys.stdout.buffer.write(b'\\f')",
      "    sys.stdout.buffer.write((page.extract_text(extraction_mode='layout') or '').encode('utf-8'))",
    ].join("\n");
    return (await run(python, ["-I", "-B", "-c", script, path], limits)).stdout;
  }
}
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
