/** The separator is required: never guess where the company name ends. */
export function splitMemory(text: string) {
  const match = /^([^|\n:]{1,250})[|:]\s*([\s\S]+)$/.exec(text.trim());
  if (!match?.[1].trim() || !match[2].trim()) return null;
  return { name: match[1].trim(), text: match[2].trim() };
}

export function clientMatches<T extends { name: string; inn: string | null }>(rows: T[], query: string) {
  const norm = (s: string) => s.trim().toLowerCase().replace(/ё/g, "е").replace(/[«»"]/g, "");
  const q = norm(query);
  if (!q) return [];
  const exact = rows.filter((c) => norm(c.name) === q || c.inn === q);
  return exact.length ? exact : rows.filter((c) => norm(c.name).includes(q));
}

export function captureTitle(text: string, max = 300) {
  const letters = Array.from(text);
  return letters.length > max ? letters.slice(0, max - 1).join("") + "…" : text;
}
