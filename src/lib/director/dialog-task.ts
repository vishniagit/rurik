import type { Context } from "./types";

// Keep the source quote intact in the card, including a spoken wake word.
export const addressPrefix = /^(?:(?:рюрик|пожалуйста)[,\s:–—-]+)+/iu;
export const reportedSpeech = /(?:^|\s)(?:если|при условии|по словам|например|пример|цитата|сказал[аи]?|говорил[аи]?|произн[её]сл?[аи]?|не (?:надо|нужно|поручай|создавай|ставь|назначай|делегируй)|отмени(?:ть)?|без задач)(?=[\s,.!?;:]|$)/iu;

/** Split natural dictation only at the start of a new instruction.
 * Quoted spans are already hidden by the caller. */
export function taskFragments(text: string) {
  return text.split(/(?<=[.!?])\s+|\n+|;\s*/u).flatMap(sentence => {
    const prefix = sentence.match(addressPrefix)?.[0] ?? "";
    if (sentence.includes("?") || reportedSpeech.test(sentence.slice(prefix.length).split(",", 1)[0])) return [sentence];
    const parts = sentence.slice(prefix.length).split(
      /,\s*(?:а\s+)?(?=(?:по\s+|в общие|в личное|затем |ещ[её] ))|(?:,\s*|\s+(?:и|а)\s+)(?:(?:а|и|затем|ещ[её])\s+)*(?=(?:поставь|поручи|пусть|назначь|делегируй|напомни|создай задачу|давай поручим|мне (?:надо|нужно))\s)/iu,
    );
    parts[0] = prefix + parts[0];
    return parts;
  });
}

const normalize = (s: string) => s.toLowerCase().replace(/ё/g, "е");

// Match only the words in the recipient position. Someone mentioned after
// the verb (e.g. «позвонить Ивану») is not the person receiving the task.
function matchesName(input: string, word: string) {
  if (input === word) return true;
  if (word.endsWith("ия")) return input === word.slice(0, -1) + "и";
  if (/(?:ова|ева|ина)$/.test(word) && input === word.slice(0, -1) + "ой") return true;
  if (word.endsWith("ая")) return input === word.slice(0, -2) + "ой";
  if (/[ая]$/.test(word)) return input === word.slice(0, -1) + "е";
  if (/(?:ский|цкий|ый)$/.test(word)) return input === word.slice(0, -2) + "ому";
  if (/[ьй]$/.test(word)) return input === word.slice(0, -1) + "ю" || input === word.slice(0, -1) + "и";
  return input === (word === "павел" ? "павл" : word) + "у";
}

export function recipientAtStart(text: string, c: Context) {
  const words: RegExpMatchArray[] = [];
  for (const match of text.matchAll(/[^\s,:–—]+/gu)) {
    words.push(match);
    if (words.length === 4) break;
  }
  const input = words.slice(0, 3).map(word => normalize(word[0]));
  const rest = (n: number) => words[n] ? text.slice(words[n].index) : "";
  if (input[0] === "мне" || input[0] === "я") return { id: c.me, rest: rest(1) };
  let length = 0;
  let id: string | null = null;
  for (const person of c.people) {
    const remaining = normalize(person.name.trim()).split(/\s+/u);
    let matched = 0;
    for (const part of input) {
      const index = remaining.findIndex(word => matchesName(part, word));
      if (index < 0) break;
      remaining.splice(index, 1);
      matched++;
    }
    if (matched > length) {
      length = matched;
      id = person.id;
    } else if (matched === length) id = null;
  }
  if (!length) return;
  // An unknown surname or a second recipient must not silently resolve to
  // the first name. Preserve the wording for clarification.
  const next = words[length]?.[0] ?? "";
  if (/^(?:и|или|[а-я-]+(?:ову|еву|ину|ской|скому|иной|овой|евой|овичу|евне))$/iu.test(next) ||
      (length === 1 && /^[А-ЯЁA-Z][а-яёa-z-]+$/u.test(next) && !/^(?:сегодня|завтра|послезавтра|через|\S+(?:ть|ться|ти|чь))$/iu.test(next))) {
    return { id: null, rest: text };
  }
  return { id, rest: rest(length) };
}

export function assignment(text: string, c: Context) {
  const match = /(?:^|\s)(поручи|пусть|назначь|делегируй|(?:поставь|создай|добавь|запланируй) задачу)[\s,:–—-]+(?:задачу\s+)?(.+)$/iu.exec(text);
  if (!match) return;
  const tail = match[2].replace(/^для\s+/iu, "");
  const person = recipientAtStart(tail, c);
  // «Поставь задачу позвонить Ивану» is a self-task. If the verb is
  // preceded by a name outside the directory, ask rather than assigning it.
  if (!person && / задачу$/iu.test(match[1]) && tail === match[2] &&
      /^(?:\S+(?:ть|ться|ти|чь)|по|на|к|до|в|завтра|сегодня|послезавтра|через)(?:\s|$)/iu.test(tail)) return;
  const prefix = text.slice(0, match.index);
  return { id: person?.id ?? null, title: (prefix + " " + (person?.rest ?? tail)).trim() };
}
