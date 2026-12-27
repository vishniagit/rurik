import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { promisify } from "node:util";
import { inflateRawSync } from "node:zlib";

const run = promisify(execFile);
export const LOCAL_TEXT_BYTES = 24 * 1024 * 1024;
/** Portable installations have no OCR worker. Keep the original file even when parsing fails. */
export async function portableText(path: string, file: { size: number; filename: string; mime: string }) {
  const {size, filename, mime} = file;
  if (size > LOCAL_TEXT_BYTES) return null;
  let text: string;
  if (/\.pdf$/i.test(filename) || mime === "application/pdf") text = await pdfText(path);
  else if (/\.(docx|xlsx)$/i.test(filename)) text = office(await readFile(path));
  else if (/\.(txt|csv|md|json|xml)$/i.test(filename) || /^(text\/|application\/(json|xml)$)/.test(mime)) {
    text = new TextDecoder("utf-8", {fatal:true}).decode(await readFile(path));
  } else return null;
  return text.replaceAll("\0", "").trim().slice(0,1_000_000) || null;
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Не удалось прочитать структуру документа");
}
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
    remaining = LOCAL_TEXT_BYTES;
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
export async function pdfText(path: string) {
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
