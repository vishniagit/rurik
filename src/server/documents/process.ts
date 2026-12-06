import { execFile } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { document, documentVersion } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { derivedPath, docKind, storagePath } from "./storage";

const run = promisify(execFile);
const MAX_TEXT = 1_000_000;

async function sh(cmd: string, args: string[], opts: { timeout?: number; cwd?: string; env?: NodeJS.ProcessEnv } = {}) {
  const { stdout } = await run(cmd, args, { timeout: opts.timeout ?? 120_000, maxBuffer: 64 * 1024 * 1024, cwd: opts.cwd, env: opts.env ?? process.env });
  return stdout;
}

async function thumbFromImage(input: string | Buffer, out: string) {
  await mkdir(dirname(out), { recursive: true });
  await sharp(input, { failOn: "none" }).rotate().resize(480, 480, { fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toFile(out);
}

async function pdfPages(pdf: string) {
  try {
    const info = await sh("pdfinfo", [pdf], { timeout: 30_000 });
    return Number(/Pages:\s+(\d+)/.exec(info)?.[1] ?? 0) || null;
  } catch {
    return null;
  }
}

async function pdfThumb(pdf: string, out: string, tmp: string) {
  await sh("pdftoppm", ["-f", "1", "-l", "1", "-png", "-scale-to", "640", pdf, join(tmp, "page")], { timeout: 60_000 });
  const png = (await readdir(tmp)).find((f) => f.startsWith("page") && f.endsWith(".png"));
  if (!png) return false;
  await thumbFromImage(join(tmp, png), out);
  return true;
}

async function ocrPdf(pdf: string, langs: string, tmp: string, maxPages = 30) {
  const dir = join(tmp, "ocr");
  await mkdir(dir);
  await sh("pdftoppm", ["-r", "200", "-gray", "-png", "-l", String(maxPages), pdf, join(dir, "p")], { timeout: 300_000 });
  const pages = (await readdir(dir)).filter((f) => f.endsWith(".png")).sort();
  const parts: string[] = [];
  for (const p of pages) parts.push(await sh("tesseract", [join(dir, p), "stdout", "-l", langs], { timeout: 120_000 }));
  return parts.join("\n\f\n");
}

export async function processDocument(documentId: string) {
  const [doc] = await db.select().from(document).where(eq(document.id, documentId));
  if (!doc) return { skipped: "missing" };
  const [ver] = await db.select().from(documentVersion).where(eq(documentVersion.documentId, documentId)).orderBy(desc(documentVersion.version)).limit(1);
  if (!ver) return { skipped: "no version" };
  const settings = (await getSetting("documents")).value;
  const src = storagePath(ver.storageKey);
  const kind = docKind(ver.mime, ver.filename);
  const tmp = await mkdtemp(join(tmpdir(), "ryurik-doc-"));
  // Made in the temp folder and put in place only if this is still the current version (a newer upload may be processed meanwhile).
  const thumb = join(tmp, "out-thumb.webp");
  const preview = join(tmp, "out-preview.pdf");
  let text = "";
  let hasThumb = 0;
  let hasPreview = 0;
  let pages: number | null = null;
  let status: "done" | "failed" | "none" = "done";
  try {
    if (kind === "pdf") {
      pages = await pdfPages(src);
      text = await sh("pdftotext", ["-layout", "-enc", "UTF-8", src, "-"]).catch(() => "");
      if (text.replace(/\s/g, "").length < 30 && settings.ocrEnabled) text = await ocrPdf(src, settings.ocrLangs, tmp);
      hasThumb = (await pdfThumb(src, thumb, tmp).catch(() => false)) ? 1 : 0;
    } else if (kind === "image") {
      await thumbFromImage(src, thumb).then(() => (hasThumb = 1)).catch(() => undefined);
      if (settings.ocrEnabled) {
        const png = join(tmp, "img.png");
        await sharp(src, { failOn: "none" }).rotate().grayscale().png().toFile(png);
        text = await sh("tesseract", [png, "stdout", "-l", settings.ocrLangs]).catch(() => "");
      }
    } else if (kind === "office") {
      const ext = ver.filename.split(".").pop() ?? "bin";
      const input = join(tmp, `input.${ext}`);
      await copyFile(src, input);
      await sh("soffice", [`-env:UserInstallation=file://${tmp}/lo`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", tmp, input], {
        timeout: 180_000, env: { ...process.env, HOME: tmp },
      });
      const pdf = join(tmp, "input.pdf");
      await copyFile(pdf, preview);
      hasPreview = 1;
      pages = await pdfPages(pdf);
      text = await sh("pdftotext", ["-layout", "-enc", "UTF-8", pdf, "-"]).catch(() => "");
      hasThumb = (await pdfThumb(pdf, thumb, tmp).catch(() => false)) ? 1 : 0;
    } else if (kind === "text") {
      text = (await readFile(src)).subarray(0, 2_000_000).toString("utf8");
    } else if (kind === "video") {
      const frame = join(tmp, "frame.jpg");
      await sh("ffmpeg", ["-y", "-ss", "1", "-i", src, "-frames:v", "1", frame], { timeout: 60_000 }).catch(() => "");
      hasThumb = await thumbFromImage(frame, thumb).then(() => 1).catch(() => 0);
      status = "none";
    } else {
      status = "none";
    }
  } catch (e) {
    console.error("document.process failed", documentId, e);
    status = "failed";
  }
  const clean = text.replace(/\u0000/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim().slice(0, MAX_TEXT);
  let current = false;
  try {
    const updated = await db.update(document).set({
      textContent: clean || null,
      textStatus: status === "done" && !clean ? "none" : status,
      hasThumb, hasPreview, pages,
    }).where(and(eq(document.id, documentId), eq(document.version, ver.version))).returning({ id: document.id });
    current = updated.length > 0;
    if (current) {
      for (const [made, name, has] of [[thumb, "thumb.webp", hasThumb], [preview, "preview.pdf", hasPreview]] as const) {
        if (!has) continue;
        const target = derivedPath(documentId, name);
        await mkdir(dirname(target), { recursive: true });
        await copyFile(made, target);
      }
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
  if (!current) return { skipped: `version ${ver.version} is no longer current` };
  // Whose file it is, what it is about, and which folder it goes to.
  {
    const { enqueue } = await import("@/lib/queue");
    await enqueue("document.link", { documentId }, { jobId: `link-${documentId}-${ver.version}-${Date.now()}`, attempts: 2 }).catch(() => undefined);
  }
  // Contracts: let Claude find the end date and amount (no-op without an AI key).
  const { looksLikeContract } = await import("./contracts");
  // Files from strangers (client bot, no client yet) don't spend Claude tokens.
  if (clean && !doc.contract && !(doc.source === "telegram" && !doc.clientId) && looksLikeContract(doc.title, clean)) {
    const { enqueue } = await import("@/lib/queue");
    await enqueue("document.contract", { documentId }, { jobId: `contract-${documentId}-${ver.version}`, attempts: 2 }).catch(() => undefined);
  }
  return { status, chars: clean.length, hasThumb, hasPreview, pages };
}
