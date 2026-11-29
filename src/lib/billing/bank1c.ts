/** Parser for bank statements in the 1C exchange format (1CClientBankExchange), as exported by Russian banks. */

export type BankDoc = {
  kind: string; number: string; date: string; amount: number;
  payerAccount: string; payerName: string; payerInn: string;
  payeeAccount: string; payeeName: string; payeeInn: string;
  purpose: string; receivedAt: string | null; writtenOffAt: string | null;
};
export type BankStatement = { accounts: string[]; dateFrom: string | null; dateTo: string | null; docs: BankDoc[] };

export class BankFormatError extends Error {}

/** Statements are usually windows-1251 («Кодировка=Windows»), sometimes DOS (cp866) or UTF-8. */
export function decodeStatement(buf: Uint8Array): string {
  const head = new TextDecoder("latin1").decode(buf.subarray(0, 64));
  if (!head.includes("1CClientBankExchange")) {
    throw new BankFormatError("Это не выписка в формате 1С (файл должен начинаться с 1CClientBankExchange)");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    const dos = new TextDecoder("ibm866").decode(buf);
    return /Кодировка=DOS/i.test(dos) ? dos : new TextDecoder("windows-1251").decode(buf);
  }
}

const toIso = (d: string | undefined) => {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec((d ?? "").trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
};
const toAmount = (s: string | undefined) => {
  const n = Number((s ?? "").replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
};

export function parseStatement(text: string): BankStatement {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/);
  if (!lines[0]?.trim().startsWith("1CClientBankExchange")) throw new BankFormatError("Это не выписка в формате 1С");
  const header: Record<string, string> = {};
  const accounts = new Set<string>();
  const docs: BankDoc[] = [];
  let current: Record<string, string> | null = null;
  let kind = "";
  for (const raw of lines.slice(1)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("СекцияДокумент")) {
      kind = line.split("=")[1]?.trim() ?? "";
      current = {};
      continue;
    }
    if (line === "КонецДокумента") {
      if (current) {
        const c = current;
        docs.push({
          kind, number: c["Номер"] ?? "", date: toIso(c["Дата"]) ?? "", amount: toAmount(c["Сумма"]),
          payerAccount: c["ПлательщикСчет"] ?? c["ПлательщикРасчСчет"] ?? "", payerName: c["Плательщик1"] ?? c["Плательщик"] ?? "", payerInn: c["ПлательщикИНН"] ?? "",
          payeeAccount: c["ПолучательСчет"] ?? c["ПолучательРасчСчет"] ?? "", payeeName: c["Получатель1"] ?? c["Получатель"] ?? "", payeeInn: c["ПолучательИНН"] ?? "",
          purpose: c["НазначениеПлатежа"] ?? "", receivedAt: toIso(c["ДатаПоступило"]), writtenOffAt: toIso(c["ДатаСписано"]),
        });
      }
      current = null;
      continue;
    }
    if (line === "КонецФайла") break;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const key = line.slice(0, eq).trim();
    const value = line.slice(eq + 1).trim();
    if (current) {
      // Purpose may be split into several keys in some banks' exports.
      current[key] = key === "НазначениеПлатежа" && current[key] ? `${current[key]} ${value}` : value;
    } else {
      header[key] = value;
      if (key === "РасчСчет") accounts.add(value);
    }
  }
  return { accounts: [...accounts], dateFrom: toIso(header["ДатаНачала"]), dateTo: toIso(header["ДатаКонца"]), docs };
}

/** Incoming payments to one of our accounts (or by our ИНН when the account isn't known). */
export function incoming(st: BankStatement, ours: { accounts: string[]; inn?: string | null }) {
  const accs = new Set([...ours.accounts, ...st.accounts].filter(Boolean));
  return st.docs.filter((d) => d.amount > 0 && (accs.has(d.payeeAccount) || (!!ours.inn && d.payeeInn === ours.inn)) && !accs.has(d.payerAccount));
}

/** Invoice numbers mentioned in a payment purpose: «Оплата по счёту № 15 от 01.12.2026», «сч.№ КП-3», «по сч 27». */
export function invoiceNumbersIn(purpose: string): string[] {
  const out = new Set<string>();
  const re = /(?<![а-яёa-z/])(?:сч[её]т[ауе]?|сч\.?|счету|счёту|инвойс[ау]?)\s*(?:на\s+оплату\s*)?(?:№|N|#|No\.?)?\s*([A-Za-zА-Яа-я]{0,4}-?\d{1,10}(?:[-/]\d{1,6})?)/gi;
  for (const m of purpose.matchAll(re)) out.add(m[1].replace(/\s/g, "").toUpperCase());
  return [...out];
}
