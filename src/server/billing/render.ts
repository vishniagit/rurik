import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import Docxtemplater from "docxtemplater";
import PizZip from "pizzip";
import QRCode from "qrcode";
import sharp from "sharp";
import type { BillingKind } from "@/db/schema";
import { storagePath } from "@/server/documents/storage";

const run = promisify(execFile);
export type ImageName = "logo" | "qr" | "stamp" | "sign";
export const BRANDING = (name: Exclude<ImageName, "qr">) => storagePath(`branding/${name}.png`);
export const CUSTOM_TEMPLATE = (kind: BillingKind) => storagePath(`templates/${kind}.docx`);
const DEFAULT_TEMPLATE = (kind: BillingKind) => join(process.cwd(), "assets", "doc-templates", `${kind}.docx`);

export async function templateFor(kind: BillingKind, custom: boolean) {
  const path = custom && existsSync(CUSTOM_TEMPLATE(kind)) ? CUSTOM_TEMPLATE(kind) : DEFAULT_TEMPLATE(kind);
  return readFile(path);
}
export async function defaultTemplate(kind: BillingKind) {
  return readFile(DEFAULT_TEMPLATE(kind));
}

export class TemplateError extends Error {}

/** Check an uploaded template compiles (unbalanced {{#…}} etc.) before accepting it. */
export function validateTemplate(buf: Buffer) {
  try {
    const doc = new Docxtemplater(new PizZip(buf), { paragraphLoop: true, linebreaks: true, delimiters: { start: "{{", end: "}}" }, nullGetter: () => "" });
    doc.render({});
    return null;
  } catch (e) {
    const err = e as { properties?: { errors?: { properties?: { explanation?: string } }[] }; message: string };
    const first = err.properties?.errors?.[0]?.properties?.explanation;
    return first ?? (/zip|end of central directory/i.test(err.message) ? "Это не файл DOCX" : err.message);
  }
}

const TRANSPARENT = sharp({ create: { width: 4, height: 4, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } } }).png().toBuffer();

/**
 * Swap pictures whose alt text (wp:docPr name/descr) is logo/qr/stamp/sign. Each picture gets its own media file
 * (templates often reuse one placeholder image for all of them), keeps its box and fits the new image inside it
 * without distortion. A missing picture (no logo uploaded, no QR) collapses to nothing.
 */
async function replaceImages(zip: PizZip, images: Partial<Record<ImageName, Buffer | null>>) {
  const docPath = "word/document.xml";
  const relsPath = "word/_rels/document.xml.rels";
  let xml = zip.file(docPath)!.asText();
  let rels = zip.file(relsPath)!.asText();
  const drawingRe = /<w:drawing>[\s\S]*?<\/w:drawing>/g;
  const replacements: [string, string][] = [];
  let n = 0;
  for (const m of xml.matchAll(drawingRe)) {
    const drawing = m[0];
    const pr = /<wp:docPr\b[^>]*>/.exec(drawing)?.[0] ?? "";
    const label = `${/\bname="([^"]*)"/.exec(pr)?.[1] ?? ""} ${/\bdescr="([^"]*)"/.exec(pr)?.[1] ?? ""}`.trim();
    const name = (["logo", "qr", "stamp", "sign"] as const).find((k) => new RegExp(`(^|\\s)${k}(\\s|$)`, "i").test(label));
    if (!name || !/r:embed="[^"]+"/.test(drawing)) continue;
    const src = images[name] ?? null;
    const ext = /<wp:extent cx="(\d+)" cy="(\d+)"/.exec(drawing);
    let cx = 12_700, cy = 12_700; // 1 pt: an absent picture takes no room
    let png = await TRANSPARENT;
    if (src) {
      png = await sharp(src).png().toBuffer();
      const meta = await sharp(png).metadata();
      if (ext && meta.width && meta.height) {
        const scale = Math.min(Number(ext[1]) / meta.width, Number(ext[2]) / meta.height);
        cx = Math.round(meta.width * scale);
        cy = Math.round(meta.height * scale);
      } else if (ext) {
        cx = Number(ext[1]);
        cy = Number(ext[2]);
      }
    }
    const id = `rIdRyurik${++n}`;
    const file = `media/ryurik-${name}-${n}.png`;
    zip.file(`word/${file}`, png);
    rels = rels.replace("</Relationships>", `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${file}"/></Relationships>`);
    const fitted = drawing
      .replace(/r:embed="[^"]+"/, `r:embed="${id}"`)
      .replace(/<wp:extent cx="\d+" cy="\d+"/, `<wp:extent cx="${cx}" cy="${cy}"`)
      .replace(/<a:ext cx="\d+" cy="\d+"/, `<a:ext cx="${cx}" cy="${cy}"`);
    replacements.push([drawing, fitted]);
  }
  for (const [from, to] of replacements) xml = xml.replace(from, to);
  zip.file(docPath, xml);
  zip.file(relsPath, rels);
  const ctPath = "[Content_Types].xml";
  const ct = zip.file(ctPath)?.asText();
  if (ct && !/Extension="png"/i.test(ct)) zip.file(ctPath, ct.replace("<Types ", "<Types ").replace(/(<Types[^>]*>)/, `$1<Default Extension="png" ContentType="image/png"/>`));
}

export async function renderDocx(template: Buffer, data: Record<string, unknown>, images: Partial<Record<ImageName, Buffer | null>>) {
  let doc: Docxtemplater;
  try {
    doc = new Docxtemplater(new PizZip(template), { paragraphLoop: true, linebreaks: true, delimiters: { start: "{{", end: "}}" }, nullGetter: () => "" });
    doc.render(data);
  } catch (e) {
    const err = e as { properties?: { errors?: { properties?: { explanation?: string } }[] }; message: string };
    throw new TemplateError(`Ошибка в шаблоне: ${err.properties?.errors?.[0]?.properties?.explanation ?? err.message}`);
  }
  const zip = doc.getZip();
  await replaceImages(zip, images);
  return zip.generate({ type: "nodebuffer", compression: "DEFLATE" }) as Buffer;
}

export async function docxToPdf(docx: Buffer) {
  const tmp = await mkdtemp(join(tmpdir(), "ryurik-bill-"));
  try {
    const input = join(tmp, "doc.docx");
    await writeFile(input, docx);
    await run("soffice", [`-env:UserInstallation=file://${tmp}/lo`, "--headless", "--norestore", "--convert-to", "pdf", "--outdir", tmp, input], {
      timeout: 120_000, env: { ...process.env, HOME: tmp },
    });
    return await readFile(join(tmp, "doc.pdf"));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}

export async function qrPng(text: string) {
  return QRCode.toBuffer(text, { errorCorrectionLevel: "M", margin: 1, width: 480 });
}

export async function brandingImages() {
  const out: Partial<Record<ImageName, Buffer | null>> = {};
  for (const n of ["logo", "stamp", "sign"] as const) out[n] = existsSync(BRANDING(n)) ? await readFile(BRANDING(n)) : null;
  return out;
}

export async function saveBranding(name: Exclude<ImageName, "qr">, input: Buffer | null) {
  const path = BRANDING(name);
  if (!input) {
    await rm(path, { force: true });
    return;
  }
  await mkdir(join(path, ".."), { recursive: true });
  const png = await sharp(input, { failOn: "none" }).rotate().resize(1200, 1200, { fit: "inside", withoutEnlargement: true }).png().toBuffer();
  await writeFile(path, png);
}

export async function saveCustomTemplate(kind: BillingKind, buf: Buffer | null) {
  const path = CUSTOM_TEMPLATE(kind);
  if (!buf) {
    await rm(path, { force: true });
    return;
  }
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, buf);
}
