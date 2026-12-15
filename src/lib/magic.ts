import { parseTaskText } from "./ru-date";
import { bestMention, nameParts, stripMention } from "./ru-names";

export type Option = { id: string; name: string };
export type Draft = {
  kind: "task" | "event" | "note";
  title: string;
  date: string;
  time: string;
  assignee: string;
  clientId: string;
  priority: "low" | "normal" | "high";
};
export const MAX_DRAFTS = 12;

/** Match only the addressee, never the object of «позвонить Ивану». */
export function resolvePerson(raw: string, users: Option[], me: string): string {
  const name = raw.trim().toLowerCase().replace(/ё/g, "е");
  if (!name || /^(я|мне|меня|себе)$/.test(name)) return me;
  const exact = users.filter((u) => u.name.toLowerCase().replace(/ё/g, "е") === name);
  if (exact.length) return exact.length === 1 ? exact[0].id : "";
  const matches = users.filter((u) =>
    name.split(/\s+/).every((word) =>
      nameParts(u.name).some((part) => {
        const stem = part.replace(/[аяйь]$/, "");
        return word === part || [stem + "е", stem + "у", stem + "ю", part + "у"].includes(word);
      }),
    ),
  );
  return matches.length === 1 ? matches[0].id : "";
}

export function parseMagic(
  input: string,
  users: Option[],
  clients: Option[],
  me: string,
  context = "",
  now = new Date(),
): Draft[] {
  const phrases = input.split(
    /(?:[\n;]+|[.!?]\s+(?!\d)|,?\s+(?:а|затем|потом|далее|и ещё)\s+|,?\s+и\s+(?=(?:мне|назнач|постав|поручи|создай|[а-яё]+[ую]\s+(?:завтра|до|в\s|сегодня))))/i,
  );
  return phrases
    .map((s) => s.trim().replace(/^[,.\s–—-]+|[,.\s]+$/g, ""))
    .filter(Boolean)
    .map((phrase) => {
      const parsed = parseTaskText(phrase, now);
      let title = parsed.title
        .replace(/^(?:поставь|поручи|создай|добавь|запиши|напомни|назначь|назначить|запланируй)\s+/i, "")
        .replace(/^(?:задач[ау]|поручение)\s+/i, "")
        .trim();
      const kind = /^(?:встреч[ау]|совещание|созвон|план[её]рк[ау]|переговоры)(?:\s|$)/i.test(title)
        ? "event"
        : /^(?:заметка|заметку|запомни)[ :]/i.test(title)
          ? "note"
          : "task";
      let assignee = me;
      if (kind === "task") {
        const first = title.match(/^([а-яё-]+)[ ,:—-]+/i)?.[1];
        if (first) {
          const id = resolvePerson(first, users, me);
          const addressed =
            (/^(?:поручи|поставь(?!\s+задачу))\s+/i.test(phrase) && !/^задач/i.test(first)) ||
            /^[^ ]+ задачу /i.test(title) ||
            users.some((u) => resolvePerson(first, [u], me) === u.id && u.id !== me);
          if (id || addressed) {
            assignee = id;
            if (id)
              title = title
                .slice(first.length)
                .trim()
                .replace(/^[,:—-]\s*|^задачу\s+/i, "");
          }
        }
      }
      const client = bestMention(phrase, clients);
      // Dates and times in memories are facts. Only tasks and events consume them as deadlines.
      if (kind === "note") title = phrase.replace(/^(?:(?:запиши|создай|добавь)\s+)?(?:заметка|заметку|запомни)[ :]+/i, "");
      if (client && kind === "note") title = stripMention(title, client.name) || title;
      return {
        kind,
        title: title.charAt(0).toUpperCase() + title.slice(1),
        assignee,
        date: kind === "note" ? "" : (parsed.date ?? ""),
        time: kind === "note" ? "" : (parsed.time ?? ""),
        clientId: client?.id ?? context,
        priority: /(?:срочно|важно)/i.test(phrase) ? "high" : "normal",
      };
    });
}
