/** Whose text is this? Only exact signs: ИНН, email, mail domain, phone, the client's name. */
export type KnownClient = { id: string; names: string[]; inn: string | null; emails: string[]; domains: string[]; phones: string[] };
export type Own = { inn?: string; email?: string; phone?: string; name?: string };
export type Match = { id: string; score: number; reason: string };

const PUBLIC_DOMAINS = new Set(["gmail.com", "mail.ru", "yandex.ru", "ya.ru", "bk.ru", "inbox.ru", "list.ru", "rambler.ru", "outlook.com", "hotmail.com", "icloud.com"]);
const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[«»"'“”„]/g, " ").replace(/\s+/g, " ").trim();
const phone10 = (s: string) => { const d = s.replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : ""; };
const hasWord = (hay: string, needle: string) => {
  for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + 1)) {
    // A hyphen joins: «Альфа» is not «Альфа-Банк».
    if (!/[a-zа-я0-9-]/.test(hay[i - 1] ?? " ") && !/[a-zа-я0-9-]/.test(hay[i + needle.length] ?? " ")) return true;
  }
  return false;
};

/** Score ≥ 10 is a sign strong enough to link on its own, when only one client has it. */
export function matchClients(text: string, title: string, clients: KnownClient[], own: Own = {}): { sure: Match | null; candidates: Match[] } {
  const body = norm(text);
  const head = norm(title.replace(/[_.]+/g, " "));
  const inns = new Set(text.match(/(?<!\d)(\d{12}|\d{10})(?!\d)/g) ?? []);
  const emails = new Set((text.toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) ?? []));
  const domains = new Set([...emails].map((e) => e.split("@")[1]));
  const phones = new Set((text.match(/(?:\+7|(?<!\d)8)[\s\-()]*(?:\d[\s\-()]*){10}/g) ?? []).map(phone10));
  const ownPhone = phone10(own.phone ?? "");
  const found: Match[] = [];
  for (const c of clients) {
    const signs: [number, string][] = [];
    if (c.inn && c.inn !== own.inn && inns.has(c.inn)) signs.push([20, `в тексте ИНН ${c.inn}`]);
    const email = c.emails.map((e) => e.toLowerCase()).find((e) => e !== own.email?.toLowerCase() && emails.has(e));
    if (email) signs.push([15, `в тексте адрес ${email}`]);
    const domain = c.domains.map((x) => x.toLowerCase()).find((x) => !PUBLIC_DOMAINS.has(x) && x !== own.email?.split("@")[1]?.toLowerCase() && domains.has(x));
    if (domain) signs.push([10, `в тексте почта домена ${domain}`]);
    const phone = c.phones.map(phone10).find((p) => p && p !== ownPhone && phones.has(p));
    if (phone) signs.push([12, "в тексте телефон клиента"]);
    for (const name of c.names) {
      const n = norm(name);
      // A short or generic name proves nothing.
      if (n.length < 5 || n === norm(own.name ?? "")) continue;
      const bare = n.replace(/^(ооо|ао|пао|зао|ип|нко)\s+/, "");
      const variants = bare.length >= 5 && bare !== n ? [n, bare] : [n];
      const inTitle = variants.find((v) => hasWord(head, v));
      // A short name in a file name may be anybody's word: only a suggestion.
      if (inTitle) { signs.push([inTitle.length >= 6 ? 10 : 5, `в названии файла «${name}»`]); break; }
      if (variants.some((v) => hasWord(body, v))) { signs.push([5, `в тексте упомянут «${name}»`]); break; }
    }
    if (signs.length) {
      signs.sort((a, b) => b[0] - a[0]);
      found.push({ id: c.id, score: signs.reduce((s, x) => s + x[0], 0), reason: signs[0][1] });
    }
  }
  found.sort((a, b) => b.score - a.score);
  const strong = found.filter((f) => f.score >= 10);
  return { sure: strong.length === 1 ? strong[0] : null, candidates: found.slice(0, 5) };
}
