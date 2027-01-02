import { operationId } from "@/lib/director/id";
import { specialistRequest, type AgentMode } from "./agents";
import { conversationIntent } from "./conversation-intent";
import { addressPrefix, assignment, recipientAtStart, reportedSpeech, taskFragments } from "./dialog-task";
import { parseTaskText } from "@/lib/ru-date";
import { type Card, type Command, type Context, type Kind, type Project, writable, shortDate, labels } from "./types";
const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/g, " ")
    .trim();
const stem = (w: string) =>
  w.length > 4 ? w.replace(/(?:иями|ого|ому|ами|ого|ия|ую|ой|ый|ые|ов|ей|ом|ам|ах|у|е|ы|а|и|я|ю)$/, "") : w;
const words = (s: string) =>
  norm(s)
    .split(" ")
    .map(stem)
    .filter((s) => s.length >= 3);
const tidy = (s: string) =>
  s
    .replace(/^[,.:–—\s-]+|[,.!;\s]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const numbers = [
  "первую",
  "вторую",
  "третью",
  "четвертую",
  "пятую",
  "шестую",
  "седьмую",
  "восьмую",
  "девятую",
  "десятую",
];
export function selectedNumbers(s: string, items: Card[]) {
  const terms = norm(s).split(" ");
  return items.filter((i) => terms.includes(numbers[i.n - 1]) || terms.includes(String(i.n))).map((i) => i.id);
}
const hours: Record<string, number> = {
  пяти: 5, шести: 6, семи: 7, восьми: 8, девяти: 9, десяти: 10, десять: 10,
  одиннадцать: 11, двенадцать: 12, тринадцать: 13, четырнадцать: 14, пятнадцать: 15,
  шестнадцать: 16, семнадцать: 17, восемнадцать: 18, девятнадцать: 19, двадцать: 20,
};
function when(s: string, now: Date) {
  const clean = s.replace(/(?<![а-яё])(?:на|к|до) (сегодня|завтра|послезавтра)/gi, "$1").replace(
    /(?<![а-яё])(к|до|в) ([а-яё]+)(?: часов)?(?: (утра|дня|вечера|ночи))?(?![а-яё])/giu,
    (original, at: string, word: string, part?: string) => {
      const hour = hours[word.toLowerCase().replace(/дцати$/, "дцать")];
      if (!hour) return original;
      const evening = hour < 12 && /^(?:дня|вечера)$/iu.test(part ?? "");
      return at + " " + (evening ? hour + 12 : hour) + ":00";
    },
  );
  // The shared parser returns its input for date-only phrases. A marker
  // lets us tell a bare reply («завтра к 15») from a new instruction.
  const p = parseTaskText("• " + clean, now);
  return {
    date:
      p.time &&
      !/сегодня|завтра|через|понедель|вторник|сред[уеы]|четверг|пятниц|суббот|воскресен|\d{1,2}[. ](?:\d\d|[а-я]{3,})/i.test(
        clean,
      )
        ? ""
        : p.date || "",
    time: p.time || "",
    title: tidy(p.title.slice(1)),
  };
}
export function persons(text: string, c: Context) {
  const s = norm(text).split(" ");
  const list = c.people.filter((p) =>
    p.name
      .split(" ")
      .some((w) =>
        s.some(
          (t) =>
            t.length >= 3 &&
            (stem(t) === stem(norm(w)) || t === norm(w) + "у" || t === norm(w) + "а" || t === norm(w) + "е"),
        ),
      ),
  );
  const full = list.filter(
    (p) =>
      p.name.includes(" ") &&
      p.name.split(" ").every((w) => s.some((t) => t === norm(w) || t === norm(w) + "у" || stem(t) === stem(norm(w)))),
  );
  return full.length ? full : list;
}
const rubles = /(?<!\d)\d+(?:[ \u00a0\u202f]\d{3}){0,5}(?:[.,]\d{1,2})?\s*(?:(?:тыс\.?|млн)\s*)?(?:₽|руб(?:лей|ля|ль)?(?![а-яё]))/iu;
// Stemming drops short words, including the 1 in «Проект 1». For names with
// numbers require the entire name together, excluding amounts and dates.
function numberedProjectText(q: string) {
  const text = q
    .replace(new RegExp(rubles.source, "giu"), " ₽ ")
    .replace(/(?<!\d)\d{1,4}[./-]\d{1,2}(?:[./-]\d{2,4})?(?!\d)/gu, " ")
    .replace(/(?<!\d)\d{1,2}(?:-го)?\s+(?:числа|января|февраля|марта|апреля|мая|июня|июля|августа|сентября|октября|ноября|декабря)(?:\s+\d{4}(?!\d))?/giu, " ");
  return " " + norm(text).replace(/(^| )проект(?:а|у|е|ом) (?=\d)/gu, "$1проект ") + " ";
}
export function namedProjects(q: string, projects: Project[]) {
  const clean = " " + norm(q) + " ",
    s = words(q);
  let numbered: string | undefined;
  const scores = projects.map((p) => ({
    p,
    n: Math.max(
      ...[p.name, ...p.aliases].map((a) => {
        const keys = words(a);
        if (/\d/u.test(a)) {
          numbered ??= numberedProjectText(q);
          const label = norm(a);
          const name = /^\d+$/u.test(label) ? "проект " + label : label;
          return numbered.includes(" " + name + " ") ? 20 + keys.length : 0;
        }
        if (clean.includes(" " + norm(a) + " ")) return 20 + keys.length;
        if (keys.length && keys.every((k) => s.includes(k))) return 10 + keys.length;
        // «По проекту были расходы» must not pick «Закрытый проект»
        // or «Стенд расходов» by just the generic last word of the name.
        const last = keys.at(-1);
        if (!last || last === "проект" || / по (?:этому )?проекту /u.test(clean)) return 0;
        return keys.length > 1 && s.includes(last) ? 1 : 0;
      }),
    ),
  }));
  const best = Math.max(1, ...scores.map((x) => x.n));
  return scores.filter((x) => x.n === best).map((x) => x.p);
}
function route(q: string, c: Context, kind: Kind, person: string | null, topic: string | null) {
  const s = norm(q);
  const personal = /(?:^| )(?:в личное|это личное|личная задача|лично мне)/.test(s);
  const result = (projectId: string | null, reason: string, missing: string[] = []) => ({
    projectId,
    reason,
    personal,
    missing,
  });
  if (personal || /(?:^| )в общие/.test(s)) return result(null, personal ? "Личная запись" : "Указаны общие");
  const projects = c.projects.filter((p) => !p.archived);
  const named = namedProjects(q, projects);
  const ambiguous = (ps: Project[]) => result(null, "Куда отнести? " + ps.map((p) => p.name).join(" или "), ["Проект"]);
  if (named.length > 1) return ambiguous(named);
  if (named[0] && c.document && c.document.projectId !== named[0].id)
    return result(named[0].id, "Документ в другом проекте. Подтвердите назначение", ["Проект"]);
  if (named[0]) return result(named[0].id, "Название в реплике");
  if (c.document) return result(c.document.projectId, "Выбран материал «" + c.document.title + "»");
  if (/туда же|по нему|по ней|к нему/.test(s) && topic) return result(topic, "Последняя тема");
  if (c.projectId && /(?:^| )по (?:этому )?проекту(?: |$)/u.test(s)) return result(c.projectId, "Открытый проект");
  if (/по договору клиента|по клиенту/.test(s)) {
    const options = projects.filter((p) => p.clientId);
    if (options.length > 1) return ambiguous(options);
  }
  if (/(?:еще мысль|общая идея)/.test(s)) return result(null, "Отдельная мысль");
  if (kind === "task" && c.projectId && /^поставь мне задачу(?: |$)/u.test(s)) return result(c.projectId, "Открытый проект");
  if (topic && kind !== "idea") return result(topic, "Продолжение темы");
  if (c.projectId) return result(c.projectId, "Открытый проект");
  const keys = words(q).filter((w) => w.length >= 4 && !/задач|постав|провер|созда|завтр/.test(w));
  const related = projects.filter((p) => {
    const data = words(
      [
        p.goal,
        ...c.records.filter((r) => r.projectId === p.id && r.status === "confirmed").map((r) => r.title),
        ...c.tasks.filter((t) => t.projectId === p.id).map((t) => t.title),
      ].join(" "),
    );
    return keys.some((k) => data.includes(k)) || (person && person !== c.me && Object.hasOwn(p.members, person));
  });
  if (related.length > 1) return ambiguous(related);
  if (related.length) return result(related[0].id, "Связь с целью, участниками или материалами");
  if (/по проекту|к проекту/.test(s)) return ambiguous(projects);
  return result(null, "Без привязки к проекту");
}
export function validate(i: Card, c: Context): Card {
  const missing: string[] = i.missing.filter((m) => m === "Проект" || m === "Предмет" || m === "Уточните действие");
  if (!i.title.trim() || i.title.length > (i.kind === "task" ? 300 : 12000) ||
      (i.kind === "task" && /^(?:задачу|задачи|мне)$/u.test(norm(i.title)))) missing.push("Формулировка");
  if (i.projectId && !c.projects.some((p) => p.id === i.projectId && writable(p, c.me)))
    missing.push("Нет права записи");
  if (i.personal && i.projectId) missing.push("Личная запись без проекта");
  let similar: string | undefined;
  if (i.kind === "task") {
    if (!c.people.some((p) => p.id === i.assignee) || (i.personal && i.assignee !== c.me)) missing.push("Исполнитель");
    if (!i.date && (i.assignee !== c.me || i.time)) missing.push("Срок");
    const a = words(i.title);
    const duplicate = c.tasks.find(
      (t) =>
        t.status === "open" &&
        t.projectId === i.projectId &&
        t.personal === i.personal &&
        t.assignee === i.assignee &&
        (norm(t.title) === norm(i.title) ||
          (a.length >= 2 &&
            a.filter((k) => words(t.title).includes(k)).length / Math.max(a.length, words(t.title).length) >= 0.75)),
    );
    similar = duplicate?.id;
    if (similar && !i.choice) missing.push("Похожая задача");
  }
  return { ...i, missing, similar };
}
export function amend(i: Card, patch: Partial<Card>, c: Context) {
  const next = {
    ...i,
    ...patch,
    manual: true,
    direct: false,
    missing: i.missing.filter((m) =>
      m === "Проект" ? patch.projectId === undefined : m === "Предмет" && !patch.title,
    ),
  };
  if (patch.projectId !== undefined) next.reason = "Выбрано вручную";
  delete next.dialogTurn;
  if (next.personal) {
    next.projectId = null;
    next.assignee = c.me;
  }
  if (!patch.choice && (patch.title || patch.assignee || patch.projectId !== undefined)) delete next.choice;
  return validate(next, c);
}
export const eligible = (i: Card, c: Context) =>
  i.kind === "task" &&
  i.direct &&
  !i.manual &&
  i.assignee === c.me &&
  !i.missing.length &&
  !i.similar &&
  !i.personal &&
  (!c.projectId || i.projectId === c.projectId) &&
  !i.target;

/** Automatic mode can only commit a single, complete command. A fragment
 * extracted from a question, pasted text or a compound request needs review. */
export function automaticTask(cmd: Extract<Command, { op: "say" }>, fresh: Card[], c: Context) {
  if (cmd.voice || cmd.agent === "editor" || cmd.agent === "coordinator" || fresh.length !== 1 || fresh[0].quote !== cmd.text.trim()) return;
  if (/не (?:создавай|ставь)|только запиши|пока просто запиши (?:всё|все)|без задач/i.test(cmd.text)) return;
  if (/(?:,|\s(?:и|а|затем|ещ[её]))\s+(?:поставь|поручи|создай|назначь|добавь|напомни|запиши|запомни|составь|покажи|расскажи)(?:\s|$)/iu.test(cmd.text)) return;
  if (eligible(fresh[0], c)) return fresh[0].id;
}

// Preserve the reported amount and date in the memory text. A day without
// a month is not a deadline and must not be completed by the model.
function expenseFact(quote: string) {
  if (quote.length > 500 || !rubles.test(quote) || /[?;«“„"]/u.test(quote)) return;
  const body = quote.replace(/^(?:з?апиши|запомни|зафиксируй)(?:\s*[:,]\s*|\s+)(?:что\s+)?/iu, "");
  const s = norm(body);
  if (!/^(?:по (?:этому )?проекту? |был |были |расходы? |потратили? |\d{1,2} числа )/u.test(s)) return;
  if (/(?:^| )(?:и|если|ли|не|может|будут|будет|нужно|надо|проверь|запиши|поставь|поручи|пусть|создай|напомни|сделай|назначь|добавь|почему|сколько|какие)(?: |$)/u.test(s)) return;
  const paid = /(?:^| )(?:были расходы|был расход|расходы? составил[аи]?|потратили?)(?: |$)/u.test(s);
  if (!paid && !(body !== quote && /(?:^| )расходы?(?: |$)/u.test(s))) return;
  return cap(body);
}
// A name or date on its own only makes sense in the context of the question
// just asked. Do not select by list order or fall back to another employee.
function followUp(line: string, card: Card, c: Context, now: Date): Partial<Card> | string | undefined {
  const phrase = tidy(line).replace(addressPrefix, "");
  if (/[?«“„"‘»”’;\n]|[.!]\s/u.test(phrase) || reportedSpeech.test(phrase)) return;
  const reply = phrase.replace(/^(?:(?:нет|лучше|точнее)[,\s]+)+/iu, "")
    .replace(/^не [а-яё-]+(?: [а-яё-]+){0,2},?\s+а\s+/iu, "");
  const value = when(reply.replace(/^(?:(?:результат )?нуж(?:ен|но)|давай(?:те)?|срок)\s+(?=(?:к|до|в|завтра|послезавтра|сегодня|через) )/iu, ""), now);
  const name = norm(value.title).replace(/^(?:исполнитель|ответственный|поручи|пусть будет|это будет|это) /u, "")
    .replace(/(?:^| )(?:срок|дедлайн)$/u, "").trim();
  const patch: Partial<Card> = {};
  if (value.date) patch.date = value.date;
  if (value.time) patch.time = value.time;
  if (!name && (value.date || value.time)) return patch;
  if (!name || /^(?:пункт|первую|вторую|третью|в личное|в общие|запиши|запомни|мне надо|мне нужно|нужно|надо|давай|сделай|поставь|создай|попроси|почему|что|как|когда|покажи|какие|проверь)(?: |$)/u.test(name)) return;
  const person = recipientAtStart(name, c);
  if (person?.id && !person.rest) return { ...patch, assignee: person.id };
  if (/^(?:да|хорошо|ок|согласен|нет|не подтверждаю|подтверждаю|позже|не знаю|без срока)$/iu.test(name)) {
    if (card.missing.includes("Исполнитель")) return "Кому поручить? Назовите имя и фамилию сотрудника.";
    if (card.missing.includes("Срок")) return "Когда нужен результат? Назовите день, например «Завтра».";
    return "Поручение осталось в черновиках. Для отправки подтвердите его в карточке.";
  }
  if ((card.missing.includes("Исполнитель") || person || reply !== phrase || /^(?:исполнитель|ответственный|поручи) /iu.test(reply)) &&
      /^[а-яёa-z-]+(?: [а-яёa-z-]+){0,2}$/iu.test(name) &&
      !/(?:ть|ться|ти|чь|нужно|должен|должна|надо)(?: |$)/iu.test(name)) {
    return "Не удалось однозначно определить исполнителя. Назовите имя и фамилию сотрудника из CRM.";
  }
}

export function parse(text: string, c: Context, original: Card[], count: number, source: string, now: Date, agent: AgentMode = "assistant") {
  let items = original.map((i) => ({ ...i })),
    topic = c.topic || c.projectId;
  const questions: string[] = [],
    changes: string[] = [];
  const active = items.filter(i => i.dialogTurn && i.kind === "task" && !i.personal);
  for (const i of items) delete i.dialogTurn;
  if (agent === "assistant" && active.length === 1 && !c.document) {
    const pending = active[0];
    if (/^(?:отмена|отмени(?: поручение| задачу)?|не отправляй|не надо отправлять|отмени черновик)$/u.test(norm(tidy(text).replace(addressPrefix, ""))) &&
        !text.includes("?")) {
      items = items.filter(i => i !== pending);
      changes.push("Убрал черновик № " + pending.n + ". Ничего не отправлено.");
      return { items, counter: count, questions, changes, topic };
    }
    const reply = followUp(text, pending, c, now);
    if (reply) {
      const updated = typeof reply === "string" ? pending : amend(pending, reply, c);
      updated.dialogTurn = source;
      items[items.indexOf(pending)] = updated;
      changes.push(typeof reply === "string" ? reply : "Уточнил поручение № " + pending.n + ".");
      return { items, counter: count, questions, changes, topic };
    }
  }
  let conversational: Card | undefined;
  if (specialistRequest(text, agent)) {
    // A planning or analysis request may end with a separate, explicit task.
    // Never split an editing brief or interpret arbitrary prose as an action.
    const mixed = agent !== "editor" &&
      /^((?:составь план|спланируй|проанализируй|оцени|расставь приоритеты) [^.!?;:«“„"\r\n]+)[.!?;]\s+((?:поставь|создай|добавь|запланируй) (?:мне задачу|задачу мне) [^.!?;«“„"\r\n]+[.!]?)$/iu.exec(text.trim());
    if (!mixed) return { items, counter: count, questions: [text.trim()], changes, topic };
    questions.push(mixed[1]);
    text = mixed[2];
  }
  let previous = "",
    lastAction = "";
  // Keep quoted speech in one fragment, even when it contains a full stop or several commands.
  const quoted: string[] = [];
  const input = text.replace(/[«“„"‘][\s\S]*?[»”"’]|(?:^|(?<=\s))з?апиши\s*,(?=\s*по проекту\s)/gi,
    (fragment) => "«" + (quoted.push(fragment) - 1) + "»");
  for (const raw of taskFragments(input)) {
    const quote = raw.trim().replace(/«(\d+)»/g, (original, i) => quoted[Number(i)] ?? original);
    if (!quote) continue;
    if (items.length > 200) break;
    const addressed = tidy(quote).replace(addressPrefix, "");
    const spoken = agent === "assistant"
      ? addressed.replace(/^(?:(?:ну|ладно|хорошо|отлично|тогда|слушай|кстати|и ещ[её]|давай так)[,\s:–—-]+)+(?=(?:нужно|надо|необходимо|нам|пусть|поручи|попроси|поставь|давай) )/iu, "")
      : addressed;
    let q = spoken.replace(/^давай(?:те)? (?:поручим|назначим|делегируем) /iu, "Поручи ")
      .replace(/^давай(?:те)? (?:поставим|создадим) задачу /iu, "Поставь задачу ");
    const s = norm(q);
    if (q.endsWith("?") || /^(?:как (?:поставить|поручить|создать|назначить)|можно ли|стоит ли|нужно ли|можешь ли) /u.test(s)) {
      questions.push(q);
      continue;
    }
    if (/^(остальное оставь|пока просто запиши эту идею|остальное без изменений|подтверждаю|рюрик подтверждаю)/.test(s))
      continue;
    if (/^(?:создай|сохрани) только /.test(s)) {
      changes.push("Выберите номера и подтвердите сохранение.");
      continue;
    }
    const guarded = reportedSpeech.test(q) || /[«“„"‘»”’]/u.test(q);
    // Keep an explicit number even if that card was removed. Never fall back to another card.
    const address = s.replace(/^(?:(?:теперь|перенеси|измени|поставь|исправь|в) )+/, "");
    const ordinal = numbers.indexOf(address.split(" ")[0]);
    const numbered = address.match(/^пункт(?:е)? (\d+)(?: |$)/);
    const number = numbered ? Number(numbered[1]) : ordinal >= 0 ? ordinal + 1 : undefined;
    const corrected = when(q, now);
    const tasks = items.filter(i => i.kind === "task");
    const deadlineFor = s.match(/^([а-яa-z-]+(?: [а-яa-z-]+){0,2}) срок /)?.[1];
    const recipient = deadlineFor && recipientAtStart(deadlineFor, c);
    const scoped = recipient && !recipient.rest ? recipient : undefined;
    const deadline = /^(?:срок|нет|лучше|точнее) /u.test(s) || scoped;
    const bareDate = !corrected.title && !!corrected.date && tasks.some(i => !i.date);
    const numberedText = number === undefined ? norm(corrected.title)
      : norm(corrected.title).replace(/^(?:(?:теперь|перенеси|измени|поставь|исправь|в) )+/, "")
        .replace(numbered ? /^пункт(?:е)? \d+\s*/u : /^\S+\s*/u, "");
    const setPerson = /^(?:исполнитель|ответственный)(?: |$)/u.test(numberedText);
    const person = (setPerson || number !== undefined) && !deadlineFor
      ? recipientAtStart(numberedText.replace(/^(?:исполнитель|ответственный) /u, ""), c)
      : undefined;
    const assigning = setPerson || (person && !person.rest);
    const explicit = /^(?:последнюю|это к|это в)(?: |$)/.test(address);
    if (!guarded && (number !== undefined || explicit || setPerson || bareDate ||
      (items.length && deadline && !!corrected.date))) {
      // Only a named person, a card number, or one unambiguous draft can
      // receive a follow-up. Never apply a bare reply to the last of many.
      const candidates = scoped ? tasks.filter(i => scoped.id && i.assignee === scoped.id) : tasks;
      const missing = candidates.filter(i => i.missing.includes(assigning ? "Исполнитель" : "Срок"));
      const target = number !== undefined ? items.find(i => i.n === number) : explicit ? items.at(-1)
        : candidates.length === 1 ? candidates[0] : missing.length === 1 ? missing[0] : null;
      if (!target) {
        changes.push("Уточните номер пункта.");
        continue;
      }
      if (/убери|исключи/.test(s)) {
        items = items.filter((i) => i !== target);
        changes.push("Убрал из разбора № " + target.n);
        continue;
      }
      const patch: Partial<Card> = {};
      if (assigning) {
        if (!person?.id || person.rest || target.kind !== "task" || (target.personal && person.id !== c.me)) {
          changes.push(target.personal ? "Личную задачу нельзя поручить другому человеку." : "Уточните имя и фамилию исполнителя.");
          continue;
        }
        patch.assignee = person.id;
      }
      if (corrected.date) patch.date = corrected.date;
      if (corrected.time) patch.time = corrected.time;
      const named = assigning ? [] : namedProjects(q, c.projects);
      if (named.length === 1) {
        patch.projectId = named[0].id;
        patch.personal = false;
      }
      if (/в общие|в личное/.test(s)) {
        patch.personal = s.includes("личное");
        patch.projectId = null;
      }
      if (!Object.keys(patch).length) {
        changes.push("Уточните, что изменить в № " + target.n);
        continue;
      }
      items[items.indexOf(target)] = amend(target, patch, c);
      changes.push(
        "Исправил черновик № " +
          target.n +
          (patch.assignee ? " · " + c.people.find(p => p.id === patch.assignee)?.name : "") +
          (patch.date ? " · " + shortDate(patch.date) : "") +
          (patch.time ? " в " + patch.time : "") +
          ". Остальные пункты без изменений.",
      );
      continue;
    }
    const imperative = agent === "coordinator" && /^(?:подготовь|напиши|составь|позвони|согласуй|отправь|сверь|закажи|запроси|свяжись|обсуди|проведи|встреться|напомни) /u.test(s);
    if (!imperative && (
      /^(?:что|какой план) (?:на )?(?:сегодня|завтра|послезавтра)$/.test(s) ||
      /^(?:план на|встречи|мой день|какие |почему|что ты запомнил|где мы|с чего|что (?:у меня|дальше|решили)|когда|сколько|како|кто |покажи|найди|сравни(?!ть)|подготовь|напиши|составь|отредактируй|сократи|добавь в (?:письмо|текст)|сохрани (?:сравнение|ответ|результат)|прочитай|продолжи|итоги дня)/.test(
        s,
      ) ||
      /^(?:мои задачи|мои поручения|задачи (?:на|по|без|у)|просроченные задачи|что (?:просрочено|на проверке|на контроле)|кому (?:я )?поручил)(?: |$)/.test(s) ||
      q.endsWith("?")
    )) {
      questions.push(q);
      continue;
    }
    if (
      /(?:^| )(?:не ставь|не создавай|не поручай|ничего не ставь|не надо ставить|отмени задачу)/.test(s) &&
      !/запомни|просто запиши/.test(s)
    )
      continue;
    let kind: Kind = "note";
    const intent = agent === "assistant" && !guarded ? conversationIntent(spoken, c) : undefined;
    const delegation = intent ? { id: intent.assignee, title: intent.title } : assignment(q, c);
    const delegate = !!delegation || /(?:^| )(?:поручи|пусть|назначь|делегируй) /.test(s) ||
      (agent === "assistant" && /^(?:поставь|создай|добавь|запланируй) задачу /u.test(s));
    const direct = q === tidy(quote) && /^(?:(?:по|для) [а-яa-z0-9]+ )?(?:поставь|создай|запланируй|добавь|напомни) (?:задачу )?мне /.test(
      s,
    );
    const expense = !delegate && !direct && expenseFact(quote);
    if (agent === "assistant" && !guarded && !intent &&
        /^(?:(?:нам )?(?:нужно|надо|необходимо) (?:обсудить|понять|ли|было|будет|подумать|решить как)|(?:нужно|надо) .* (?:ли|или|если)|(?:кто|зачем|кому|как|где|стоит ли) .*(?:поручи|пусть|назначь))/u.test(s)) {
      questions.push(quote);
      continue;
    }
    if (expense) kind = "fact";
    else if (guarded ||
      /сказал|говорил|по словам|цитат|«|“|["”]|^если |^при условии|только запиши|просто запомни|просто запиши|уже (?:все )?сделал/.test(
        q.toLowerCase(),
      )
    )
      kind = "note";
    else if (/может|иде[яю]|мысль|(?:надо|нужно) бы|можно бы|хорошо бы|неплохо бы/.test(s)) kind = "idea";
    else if (intent) kind = "task";
    else if (/решили|утвердили|отменили|приняли решение/.test(s)) kind = "decision";
    else if (/договорились/.test(s)) kind = "agreement";
    else if (/ограничение|нельзя/.test(s)) kind = "constraint";
    else if (/прислал|получили|завершил|уже |факт /.test(s)) kind = "fact";
    else if (/открытый вопрос/.test(s)) kind = "question";
    else if (
      imperative || delegate ||
      direct ||
      /^(?:в личное |в общие |по \S+ )?(?:мне |надо |нужно |затем |поставь |добавь |создай |напомни |\S+ть(?: |$)|\S+ти |проверь |сделай )/.test(
        s,
      ) ||
      (/^по /.test(s) && previous === "task")
    )
      kind = "task";
    if (!guarded && /^(?:исправь|забудь)(?: |$)|отменили.*утвердили/.test(s))
      kind = s.startsWith("забудь") ? "forget" : "replace";
    if (agent !== "assistant" && kind === "note" && !/(?:з?апиши|запомни|сохрани|зафиксируй|заметк|личн|в общие|только|не ставь|не создавай)/u.test(s)) {
      questions.push(quote);
      continue;
    }
    const assignee = kind === "task" && delegate ? delegation?.id ?? null : c.me;
    const r = route(q, c, kind, assignee, topic);
    if (r.projectId && !r.missing.length) topic = r.projectId;
    if (r.personal || /в общие/.test(s)) topic = null;
    const p = c.projects.find((p) => p.id === r.projectId);
    if (kind === "task" && delegation) q = delegation.title;
    if (p && namedProjects(q, [p]).length)
      q = q.replace(/(?:^|\s)(по|к|для)\s+(?:проекту\s+)?([^,–—\s]+)(?:\s+([^,–—\s]+))?/i, (m, a, b, d) =>
        d && norm(p.name) === norm(b + " " + d)
          ? " "
          : namedProjects(b, [p]).length
            ? " " + (d || "")
            : d && namedProjects(b + " " + d, [p]).length
              ? " "
              : m,
      );
    q = tidy(q.replace(/^(?:в личное|это личное|в общие|и ещ[её] мысль|мысль|идея|решили|запомни)\s*/i, ""));
    let date = "",
      time = "",
      target: string | undefined;
    if (kind === "task") {
      const task = when(
        tidy(q).replace(
          /^(?:(?:поставь|поручи|создай|задачу|задачи|пусть|мне|надо|нужно|затем|напомни|добавь|запланируй)[\s,:–—-]+)+/i,
          "",
        ),
        now,
      );
      date = task.date;
      time = task.time;
      q = task.title
        .replace(/[, ]+(?:срок|дедлайн)\s*[:–—-]?$/iu, "")
        .replace(/^проверит /i, "Проверить ")
        .replace(/^согласует /i, "Согласовать ")
        .replace(/^пришл[её]т/i, "Прислать")
        .replace(/^отправит /i, "Отправить ")
        .replace(/^подготовит /i, "Подготовить ");
      if (/—|–/.test(quote) && lastAction && !/\S+ть /.test(q)) q = lastAction + " " + q.toLowerCase();
      lastAction = q.split(" ")[0];
    }
    if (kind === "replace" || kind === "forget") {
      const candidates = c.records.filter(
        (m) =>
          m.projectId === r.projectId && m.status === "confirmed" && Object.hasOwn(labels, m.kind) && m.kind !== "work",
      );
      // Only the old wording identifies the record. A replacement can mention another record.
      const subject = norm(q).replace(/^(?:исправь|забудь|отменили) (?:запись )?(?:про )?/, "");
      const keys = words(kind === "replace" ? subject.split(/ утвердили | на /)[0] : subject);
      const matches = candidates.filter((m) => keys.some((w) => words(m.title).includes(w)));
      target = !r.missing.length && matches.length === 1 ? matches[0].id : undefined;
      if (!target) {
        changes.push("Уточните запись на вкладке «Память».");
        continue;
      }
      const old = candidates.find((m) => m.id === target)!;
      q = kind === "forget" ? old.title : tidy(q.replace(/^.*(?:утвердили | на |исправь: )/i, ""));
      if (kind === "replace" && q.split(" ").length === 1 && /вариант/i.test(quote)) q += " вариант";
    }
    const item: Card = {
      ...r,
      id: source === "preview" ? "preview-" + (count + 1) : operationId(),
      source,
      quote,
      n: ++count,
      kind,
      title: expense || cap(tidy(q) || (kind === "task" ? "" : tidy(quote))),
      date,
      time,
      assignee,
      target,
      ...(guarded && kind === "note" ? { manual: true } : {}),
      direct:
        direct &&
        !delegate &&
        kind === "task" &&
        r.reason !== "Связь с целью, участниками или материалами" &&
        !/(?:^|\s)не |если|или |только|без задачи|потом|исправ|вместо|, нет/i.test(quote),
    };
    if (!items.some((i) => norm(i.quote) === norm(quote))) {
      const valid = validate(item, c);
      items.push(valid);
      if (agent === "assistant" && kind === "task" && delegate && !r.personal && assignee !== c.me)
        conversational = valid;
    }
    else count--;
    previous = kind;
  }
  if (conversational && !questions.length && !changes.length && items.length === original.length + 1)
    conversational.dialogTurn = source;
  return { items, counter: count, questions, changes, topic };
}
export function counts(items: Card[]) {
  const tasks = items.filter((i) => i.kind === "task").length,
    ideas = items.filter((i) => i.kind === "idea").length,
    other = items.length - tasks - ideas;
  const label = (n: number, s: string[]) =>
    n + " " + s[n % 100 >= 11 && n % 100 <= 14 ? 2 : n % 10 === 1 ? 0 : n % 10 >= 2 && n % 10 <= 4 ? 1 : 2];
  return [
    tasks && label(tasks, ["задача", "задачи", "задач"]),
    other &&
      (other === 1
        ? labels[items.find((i) => i.kind !== "task" && i.kind !== "idea")!.kind].toLowerCase().replace(/^/, "1 ")
        : label(other, ["запись", "записи", "записей"])),
    ideas && label(ideas, ["идея", "идеи", "идей"]),
  ]
    .filter(Boolean)
    .join(" · ");
}
