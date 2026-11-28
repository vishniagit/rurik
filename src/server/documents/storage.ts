import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

export const FILES_DIR = resolve(process.env.FILES_DIR ?? "/srv/ryurik/files");

/** Absolute path for a storage key, refusing anything that escapes FILES_DIR. */
export function storagePath(key: string) {
  const p = resolve(FILES_DIR, key);
  if (!p.startsWith(FILES_DIR + "/")) throw new Error("bad storage key");
  return p;
}
export const derivedPath = (docId: string, kind: "thumb.webp" | "preview.pdf") => storagePath(`derived/${docId.slice(0, 2)}/${docId}.${kind}`);

/** Stream a web ReadableStream to disk, enforcing a byte limit; returns key, size, sha256. */
export async function saveStream(body: ReadableStream<Uint8Array> | NodeJS.ReadableStream, maxBytes: number) {
  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}`;
  const final = storagePath(key);
  const tmp = `${final}.part`;
  await mkdir(dirname(final), { recursive: true });
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      size += chunk.length;
      if (size > maxBytes) return cb(new Error("TOO_LARGE"));
      hash.update(chunk);
      cb(null, chunk);
    },
  });
  const src = "getReader" in body ? Readable.fromWeb(body as import("node:stream/web").ReadableStream) : (body as NodeJS.ReadableStream);
  try {
    await pipeline(src, meter, createWriteStream(tmp, { mode: 0o640 }));
    await rename(tmp, final);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  return { key, size, sha256: hash.digest("hex") };
}

export async function fileExists(path: string) {
  try {
    return (await stat(path)).isFile();
  } catch {
    return false;
  }
}

export function readStream(path: string, range?: { start: number; end: number }) {
  return createReadStream(path, range);
}

export function sanitizeFilename(name: string) {
  const base = name.split(/[\\/]/).pop() ?? "file";
  return base.replace(/[\u0000-\u001f<>:"|?*]/g, "_").slice(0, 200) || "file";
}

export function guessMime(filename: string, declared?: string | null) {
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const map: Record<string, string> = {
    pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", heic: "image/heic",
    txt: "text/plain", csv: "text/csv", md: "text/markdown", json: "application/json", xml: "application/xml", html: "text/html",
    doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet", rtf: "application/rtf",
    mp3: "audio/mpeg", ogg: "audio/ogg", oga: "audio/ogg", wav: "audio/wav", m4a: "audio/mp4", mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm",
    zip: "application/zip", ics: "text/calendar", rar: "application/vnd.rar", "7z": "application/x-7z-compressed", eml: "message/rfc822",
  };
  if (declared && declared !== "application/octet-stream") return declared;
  return map[ext] ?? "application/octet-stream";
}

export type DocKind = "pdf" | "image" | "office" | "text" | "audio" | "video" | "archive" | "other";
export function docKind(mime: string, filename = ""): DocKind {
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("text/") || mime === "application/json" || mime === "application/xml") return "text";
  if (/msword|officedocument|opendocument|ms-excel|ms-powerpoint|rtf/.test(mime) || /\.(docx?|xlsx?|pptx?|od[tsp]|rtf)$/i.test(filename)) return "office";
  if (/zip|rar|7z|tar|gzip/.test(mime)) return "archive";
  return "other";
}
