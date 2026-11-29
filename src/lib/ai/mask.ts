/**
 * Personal-data masking for texts sent to Claude (152-ФЗ): phones, passports, bank cards, СНИЛС
 * are replaced by stable tokens like [ТЕЛЕФОН_1] and restored in the model's answer.
 * The same value always gets the same token within one masker, so matching (e.g. a phone in an email
 * against a client's phone) still works on tokens.
 */

type Kind = "ТЕЛЕФОН" | "ПАСПОРТ" | "КАРТА" | "СНИЛС";

function luhn(digits: string) {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function snilsOk(d: string) {
  const n = d.slice(0, 9);
  const check = Number(d.slice(9));
  if (Number(n) <= 1001998) return true; // old numbers have no checksum
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(n[i]) * (9 - i);
  const c = sum < 100 ? sum : sum === 100 || sum === 101 ? 0 : sum % 101 === 100 ? 0 : sum % 101;
  return c === check;
}

const normPhone = (s: string) => {
  const d = s.replace(/\D/g, "");
  return d.length === 11 && (d[0] === "8" || d[0] === "7") ? `7${d.slice(1)}` : d;
};

const PATTERNS: { kind: Kind; re: RegExp; valid?: (m: string) => boolean; norm: (m: string) => string }[] = [
  // Cards: 16–19 digits (so ОГРН/ОГРНИП aren't touched), Luhn-checked, before phones.
  { kind: "КАРТА", re: /(?<![\d])(?:\d[ -]?){15,18}\d(?![\d])/g, valid: (m) => { const d = m.replace(/\D/g, ""); return d.length >= 16 && d.length <= 19 && luhn(d); }, norm: (m) => m.replace(/\D/g, "") },
  // СНИЛС: 123-456-789 01 / 12345678901 with checksum.
  { kind: "СНИЛС", re: /(?<![\d])\d{3}[- ]?\d{3}[- ]?\d{3}[- ]?\d{2}(?![\d])/g, valid: (m) => { const d = m.replace(/\D/g, ""); return d.length === 11 && /[- ]/.test(m) && snilsOk(d); }, norm: (m) => m.replace(/\D/g, "") },
  // Passport RF: «паспорт 45 12 345678», «серия 4512 номер 345678».
  { kind: "ПАСПОРТ", re: /(?:паспорт[а-я]*|серия)\s*(?:РФ\s*)?(?:серия\s*)?\d{2}\s?\d{2}\s*(?:№|номер|N)?\s*\d{6}/gi, norm: (m) => m.replace(/\D/g, "") },
  // Russian phones: +7 / 8 and 10 digits, with any separators.
  { kind: "ТЕЛЕФОН", re: /(?<![\d\w])(?:\+7|8|7)[\s(-]*\d{3}[\s)-]*\d{3}[\s-]*\d{2}[\s-]*\d{2}(?![\d])/g, norm: normPhone },
];

export type Masker = { mask: (text: string) => string; unmask: (text: string) => string; count: () => number };

export function createMasker(): Masker {
  const byValue = new Map<string, string>();
  const byToken = new Map<string, string>();
  const counters: Record<Kind, number> = { ТЕЛЕФОН: 0, ПАСПОРТ: 0, КАРТА: 0, СНИЛС: 0 };
  const token = (kind: Kind, original: string, normalized: string) => {
    const key = `${kind}:${normalized}`;
    let t = byValue.get(key);
    if (!t) {
      t = `[${kind}_${++counters[kind]}]`;
      byValue.set(key, t);
      byToken.set(t, original.trim());
    }
    return t;
  };
  return {
    mask(text) {
      let out = text;
      for (const p of PATTERNS) {
        out = out.replace(p.re, (m) => (p.valid && !p.valid(m) ? m : token(p.kind, m, p.norm(m))));
      }
      return out;
    },
    unmask(text) {
      return text.replace(/\[(ТЕЛЕФОН|ПАСПОРТ|КАРТА|СНИЛС)_\d+\]/g, (t) => byToken.get(t) ?? t);
    },
    count: () => byToken.size,
  };
}

/** Deep-unmask every string inside a parsed model output. */
export function unmaskDeep<T>(value: T, m: Masker): T {
  if (typeof value === "string") return m.unmask(value) as T;
  if (Array.isArray(value)) return value.map((v) => unmaskDeep(v, m)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, unmaskDeep(v, m)])) as T;
  return value;
}

/** No-op masker when masking is off. */
export const passthrough: Masker = { mask: (t) => t, unmask: (t) => t, count: () => 0 };
