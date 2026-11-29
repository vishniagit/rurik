/** Money math for billing documents. All sums are kept in kopecks internally; prices include VAT. */

export type VatRate = 0 | 5 | 7 | 10 | 22 | null;
export const VAT_RATES: { value: string; rate: VatRate; label: string }[] = [
  { value: "none", rate: null, label: "Без НДС" },
  { value: "0", rate: 0, label: "НДС 0%" },
  { value: "5", rate: 5, label: "НДС 5%" },
  { value: "7", rate: 7, label: "НДС 7%" },
  { value: "10", rate: 10, label: "НДС 10%" },
  { value: "22", rate: 22, label: "НДС 22%" },
];
export const vatFromValue = (v: string | null | undefined): VatRate => VAT_RATES.find((r) => r.value === v)?.rate ?? null;
export const vatToValue = (r: VatRate) => (r == null ? "none" : String(r));

export type LineInput = { name: string; unit: string; qty: number; price: number; discountPct?: number; vatRate: VatRate };
export type Line = LineInput & { discountPct: number; amount: number; vat: number };

const kop = (rub: number) => Math.round(rub * 100);

/** One line: amount = qty × price × (1 − discount), VAT extracted from the amount («в т. ч. НДС»). */
export function calcLine(l: LineInput): Line {
  const discountPct = Math.min(100, Math.max(0, l.discountPct ?? 0));
  const amountK = Math.round(kop(l.price) * l.qty * (1 - discountPct / 100));
  const vatK = l.vatRate ? Math.round((amountK * l.vatRate) / (100 + l.vatRate)) : 0;
  return { ...l, discountPct, amount: amountK / 100, vat: vatK / 100 };
}

export function calcTotals(lines: LineInput[]) {
  const calc = lines.map(calcLine);
  const totalK = calc.reduce((s, l) => s + kop(l.amount), 0);
  const vatK = calc.reduce((s, l) => s + kop(l.vat), 0);
  const rates = [...new Set(calc.map((l) => l.vatRate))];
  return { lines: calc, total: totalK / 100, vat: vatK / 100, rates, count: calc.length };
}

export function vatLine(rates: VatRate[], vat: number) {
  const real = rates.filter((r): r is Exclude<VatRate, null> => r != null);
  if (!real.length) return "Без НДС";
  const label = real.length === 1 ? `НДС ${real[0]}%` : "НДС";
  return `В том числе ${label}: ${formatRub(vat)}`;
}

export function formatRub(n: number) {
  return new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}
export function formatQty(n: number) {
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 }).format(n);
}

// ---------- Amount in words ----------
const ONES_M = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const TEENS = ["десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать"];
const TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];
const SCALES: { forms: [string, string, string]; feminine: boolean }[] = [
  { forms: ["", "", ""], feminine: false },
  { forms: ["тысяча", "тысячи", "тысяч"], feminine: true },
  { forms: ["миллион", "миллиона", "миллионов"], feminine: false },
  { forms: ["миллиард", "миллиарда", "миллиардов"], feminine: false },
];

export function plural(n: number, forms: [string, string, string]) {
  const n10 = n % 10, n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return forms[1];
  return forms[2];
}

function triad(n: number, feminine: boolean) {
  const out: string[] = [];
  out.push(HUNDREDS[Math.floor(n / 100)]);
  const rest = n % 100;
  if (rest >= 10 && rest < 20) out.push(TEENS[rest - 10]);
  else {
    out.push(TENS[Math.floor(rest / 10)]);
    out.push((feminine ? ONES_F : ONES_M)[rest % 10]);
  }
  return out.filter(Boolean).join(" ");
}

export function numberInWords(n: number, feminine = false): string {
  n = Math.floor(Math.abs(n));
  if (n === 0) return "ноль";
  const parts: string[] = [];
  let scale = 0;
  while (n > 0 && scale < SCALES.length) {
    const t = n % 1000;
    if (t) {
      const s = SCALES[scale];
      const words = triad(t, scale === 0 ? feminine : s.feminine);
      parts.unshift([words, scale ? plural(t, s.forms) : ""].filter(Boolean).join(" "));
    }
    n = Math.floor(n / 1000);
    scale++;
  }
  return parts.join(" ");
}

/** «Сто двадцать тысяч рублей 50 копеек». */
export function amountInWords(amount: number) {
  const totalK = Math.round(Math.abs(amount) * 100);
  const rub = Math.floor(totalK / 100);
  const k = totalK % 100;
  const words = numberInWords(rub);
  const text = `${words} ${plural(rub, ["рубль", "рубля", "рублей"])} ${String(k).padStart(2, "0")} ${plural(k, ["копейка", "копейки", "копеек"])}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// ---------- Payment QR (ГОСТ Р 56042-2014) ----------
export type PayeeInfo = { name: string; account: string; bankName: string; bic: string; corrAccount: string; inn: string; kpp: string };

/** Returns null when requisites are incomplete (the QR would be rejected by banking apps). */
export function paymentQrString(p: PayeeInfo, amount: number, purpose: string) {
  if (!p.name || !/^\d{20}$/.test(p.account) || !/^\d{9}$/.test(p.bic) || !p.bankName) return null;
  const clean = (s: string) => s.replace(/[|\r\n]+/g, " ").replace(/\s{2,}/g, " ").trim();
  const fields = [
    "ST00012",
    `Name=${clean(p.name)}`,
    `PersonalAcc=${p.account}`,
    `BankName=${clean(p.bankName)}`,
    `BIC=${p.bic}`,
    p.corrAccount ? `CorrespAcc=${p.corrAccount}` : `CorrespAcc=0`,
    `Sum=${Math.round(amount * 100)}`,
    `Purpose=${clean(purpose).slice(0, 210)}`,
    p.inn ? `PayeeINN=${p.inn}` : "",
    p.kpp ? `KPP=${p.kpp}` : "",
  ].filter(Boolean);
  return fields.join("|");
}

export const KIND_LABELS = { quote: "Коммерческое предложение", invoice: "Счёт на оплату", act: "Акт", contract: "Договор" } as const;
export const KIND_SHORT = { quote: "КП", invoice: "Счёт", act: "Акт", contract: "Договор" } as const;
export const STATUS_LABELS = {
  draft: "Черновик", sent: "Отправлен", partial: "Оплачен частично", paid: "Оплачен", signed: "Подписан", cancelled: "Отменён",
} as const;

/** Effective invoice state, with «просрочен» derived from the due date. */
export function invoiceState(d: { kind: string; status: string; dueDate: string | null; total: number; paidTotal: number }, today = new Date().toISOString().slice(0, 10)) {
  if (d.kind !== "invoice") return d.status;
  if (d.status === "cancelled" || d.status === "paid") return d.status;
  if (d.dueDate && d.dueDate < today && d.paidTotal < d.total) return "overdue";
  return d.status;
}
