import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { readStream } from "./storage";

const INLINE_SAFE = /^(application\/pdf|image\/(png|jpeg|webp|gif)|audio\/|video\/|text\/plain)/;

/** Serve a file with Range support and safe Content-Disposition. */
export async function serveFile(req: Request, path: string, opts: { mime: string; filename: string; inline: boolean }) {
  const st = await stat(path);
  const inline = opts.inline && INLINE_SAFE.test(opts.mime);
  const headers = new Headers({
    "Content-Type": inline ? opts.mime : opts.mime || "application/octet-stream",
    "Content-Disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(opts.filename)}`,
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, max-age=3600",
    "X-Content-Type-Options": "nosniff",
  });
  // Chrome's PDF viewer refuses sandboxed frames; everything else gets a locked-down CSP.
  if (opts.mime !== "application/pdf") headers.set("Content-Security-Policy", "default-src 'none'; img-src 'self' data:; media-src 'self'; style-src 'unsafe-inline'; sandbox");
  const range = req.headers.get("range");
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m) {
    const start = m[1] ? Number(m[1]) : Math.max(0, st.size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), st.size - 1) : st.size - 1;
    if (start > end || start >= st.size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${st.size}` } });
    headers.set("Content-Range", `bytes ${start}-${end}/${st.size}`);
    headers.set("Content-Length", String(end - start + 1));
    return new Response(Readable.toWeb(readStream(path, { start, end })) as ReadableStream, { status: 206, headers });
  }
  headers.set("Content-Length", String(st.size));
  return new Response(Readable.toWeb(readStream(path)) as ReadableStream, { headers });
}
