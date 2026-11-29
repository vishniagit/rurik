/** Finding which client a Russian phrase talks about, across case endings: «Ромашке», «Васильку», «Сырному Двору». */

const ENDINGS = new Set([
  "", "а", "у", "ы", "е", "о", "и", "я", "ю", "ь", "й",
  "ом", "ой", "ам", "ем", "ей", "ов", "ев", "ах", "ям", "ях", "ью", "ою", "ым", "ий", "ый", "ая", "ое", "ые", "ую", "их", "ых", "им",
  "ами", "ями", "ого", "ому", "ими", "ыми", "его", "ему",
]);

const norm = (s: string) => s.toLowerCase().replace(/ё/g, "е");
const words = (s: string) => norm(s).replace(/[^a-zа-я0-9-]+/g, " ").split(" ").filter((w) => w.length >= 2);
export const nameParts = (name: string) => words(name.replace(/^\s*(ооо|оао|зао|пао|ао|ип)\s+/i, "")).filter((w) => w.length >= 3);

function stems(part: string) {
  const out = [part];
  if (/[аяоеьйыи]$/.test(part)) out.push(part.slice(0, -1));
  if (/(ый|ий|ой|ая|ое|ые)$/.test(part)) out.push(part.slice(0, -2));
  // Fleeting vowel: василек → васильк(у), замок → замк(а), купец → купц(у).
  if (/ек$/.test(part)) out.push(`${part.slice(0, -2)}ьк`, `${part.slice(0, -2)}к`);
  if (/ок$/.test(part)) out.push(`${part.slice(0, -2)}к`);
  if (/ец$/.test(part)) out.push(`${part.slice(0, -2)}ц`, `${part.slice(0, -2)}ьц`);
  return out.filter((s) => s.length >= 3);
}

const wordIs = (word: string, part: string) => stems(part).some((s) => word.startsWith(s) && ENDINGS.has(word.slice(s.length)));

const LEAD = new Set(["с", "со", "по", "для", "у", "о", "об", "клиенту", "клиента", "клиентом", "клиенте", "клиент"]);

/** The phrase without the client's name and the words that led to it: «с Ромашкой, обсудили аренду» → «обсудили аренду». */
export function stripMention(text: string, name: string) {
  const parts = nameParts(name);
  const bare = (w: string) => norm(w).replace(/[^a-zа-я0-9-]/g, "");
  const kept: string[] = [];
  for (const raw of text.split(/\s+/)) {
    const w = bare(raw);
    if (w && parts.some((p) => wordIs(w, p))) {
      while (kept.length && LEAD.has(bare(kept[kept.length - 1]))) kept.pop();
      continue;
    }
    kept.push(raw);
  }
  return kept.join(" ").replace(/^[\s,:.—-]+/, "").trim();
}

/** 0 = not mentioned; higher = more of the name matched (exact words count extra). */
export function mentionScore(text: string, name: string) {
  const ws = words(text);
  const parts = nameParts(name);
  if (!parts.length || !parts.every((p) => ws.some((w) => wordIs(w, p)))) return 0;
  const letters = parts.join("").length;
  if (letters < 4) return 0;
  return letters + (parts.every((p) => ws.includes(p)) ? 100 : 0);
}

/** The single best match, or null when nothing or several names match equally well. */
export function bestMention<T extends { name: string }>(text: string, rows: T[]): T | null {
  let best: T | null = null;
  let top = 0;
  let tie = false;
  for (const r of rows) {
    const s = mentionScore(text, r.name);
    if (s > top) [best, top, tie] = [r, s, false];
    else if (s && s === top) tie = true;
  }
  return tie ? null : best;
}
