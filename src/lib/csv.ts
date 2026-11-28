/** Minimal RFC 4180 CSV parser with ; or , auto-detection (Excel in RU uses ;). */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const sep = (firstLine.match(/;/g)?.length ?? 0) >= (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

export function toCsv(rows: (string | number | null | undefined)[][], sep = ";") {
  const esc = (v: string | number | null | undefined) => {
    let s = v == null ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^[+-]?\d[\d\s().-]*$/.test(s)) s = `'${s}`; // neutralise spreadsheet formulas, keep phones/numbers
    return /[";\n\r,]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + rows.map((r) => r.map(esc).join(sep)).join("\r\n") + "\r\n";
}

export const CLIENT_FIELDS = {
  name: ["название", "наименование", "клиент", "компания", "имя", "name", "company"],
  legalName: ["юридическое название", "полное наименование", "юрлицо", "legal name"],
  inn: ["инн", "inn"],
  kpp: ["кпп", "kpp"],
  ogrn: ["огрн", "огрнип", "ogrn"],
  phone: ["телефон", "тел", "phone", "мобильный"],
  email: ["email", "e-mail", "почта", "эл. почта", "электронная почта"],
  website: ["сайт", "website", "web"],
  address: ["адрес", "address"],
  source: ["источник", "source"],
  tags: ["теги", "метки", "tags"],
  description: ["описание", "комментарий", "примечание", "note", "comment"],
} as const;
export type ClientField = keyof typeof CLIENT_FIELDS;

export function autoMap(headers: string[]): Record<number, ClientField | null> {
  const out: Record<number, ClientField | null> = {};
  headers.forEach((h, i) => {
    const k = h.trim().toLowerCase();
    out[i] = (Object.entries(CLIENT_FIELDS).find(([, syn]) => (syn as readonly string[]).includes(k))?.[0] as ClientField) ?? null;
  });
  return out;
}
