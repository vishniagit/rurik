import { addressPrefix, assignment, recipientAtStart, reportedSpeech } from "./dialog-task";
import type { Context } from "./types";

type Intent = { title: string; assignee: string | null };

// «Надо» on its own is common in small talk. Require an actionable verb
// unless the speaker explicitly asks for a task or names a colleague.
const workVerb = new Set([
  "проверить", "перепроверить", "сверить", "согласовать", "подготовить", "составить", "собрать", "оформить",
  "выписать", "выставить", "подписать", "оплатить", "обновить", "исправить", "доработать", "утвердить",
  "уточнить", "рассчитать", "пересчитать", "посчитать", "запросить", "отправить", "выслать", "прислать",
  "передать", "предоставить", "позвонить", "связаться", "написать", "организовать", "провести", "запланировать",
  "назначить", "сдать", "загрузить", "выгрузить", "внести", "выполнить", "запустить", "разработать", "настроить",
  "распечатать", "сформировать",
]);
const workObject = / (?:заявк|задач|смет|отч[её]т|сч[её]т|оплат|плат[её]ж|расч[её]т|договор|документ|проект|заказ|клиент|презентаци|макет|бюджет|таблиц|встреч)/iu;
const timeLead = /^(?:(?:сегодня|завтра|послезавтра|утром|вечером|через|в|во|к|ко|на|до|после)$|\d)/iu;

// Reuse the same longest-name and ambiguity checks for «попроси Анну»
// (accusative) and «задачу для Анны» (genitive) as for «поручи Анне».
function objectForm(word: string, genitive: boolean, surname: boolean) {
  if (/^павел$/iu.test(word)) return "Павла";
  if (genitive && surname && /(?:ова|ева|ина|ая)$/iu.test(word)) return word.replace(/(?:ая|а)$/iu, "ой");
  if (genitive && /(?:[гкхжчшщ]а|я)$/iu.test(word)) return word.slice(0, -1) + "и";
  if (/ая$/iu.test(word)) return word.slice(0, -2) + "ую";
  if (/(?:ский|цкий|ый)$/iu.test(word)) return word.slice(0, -2) + "ого";
  if (/а$/iu.test(word)) return word.slice(0, -1) + (genitive ? "ы" : "у");
  if (/[яьй]$/iu.test(word)) return word.slice(0, -1) + "я";
  return /[бвгджзклмнпрстфхцчшщ]$/iu.test(word) ? word + "а" : word;
}

function action(tail: string, assignee: string | null, explicit: boolean, subjunctive: boolean): Intent | undefined {
  // Keep the scheduling phrase, including one before the verb. The shared
  // date parser handles «к пятнице», «завтра в 15» etc. later.
  const verb = subjunctive
    ? /(?:^|\s)([а-яё]{2,}[аиуяеёы]л[аи]?(?:ся|сь)?)(?=\s|$)/iu.exec(tail)
    : /(?:^|\s)([а-яё]+(?:ть|[сй]ти|чь)(?:ся)?)(?=\s|$)/iu.exec(tail);
  if (!verb) return;
  const lead = tail.slice(0, verb.index).trim();
  const rest = tail.slice(verb.index + verb[0].length);
  const infinitive = subjunctive
    ? verb[1].replace(/в[её]л[аи]?$/iu, "вести").replace(/л[аи]?(?:ся|сь)?$/iu, ending => /с[ья]$/iu.test(ending) ? "ться" : "ть")
    : verb[1];
  const task = workVerb.has(infinitive.toLowerCase()) ||
    (/^(?:сделать|обработать|закрыть|перенести|заказать|создать|разобрать)$/iu.test(infinitive) && workObject.test(rest));
  if (!explicit && (!rest || !task)) return;
  const words = lead ? lead.split(" ") : [];
  const date = words.findIndex(word => timeLead.test(word));
  const unknown = date < 0 ? words : words.slice(0, date);
  if (unknown.length && (assignee || unknown.length > 3 || unknown.some(w => !/^[а-яё-]+$/iu.test(w)))) return;
  if (unknown.length && !explicit && !subjunctive) return;
  const prefix = date < 0 ? "" : words.slice(date).join(" ") + " ";
  return { title: prefix + infinitive + rest, assignee };
}

/** Recognize a single new instruction. Personal commands and the existing
 * imperative forms stay with the regular planner. */
export function conversationIntent(text: string, c: Context): Intent | undefined {
  const phrase = text.trim().replace(addressPrefix, "").replace(/[.!]+$/u, "").replace(/[ \t]+/gu, " ");
  if (reportedSpeech.test(phrase) || /[?«»“„”"‘’;\r\n!]|[.]\s/u.test(phrase) ||
      /(?:^|[\s,])(?:не|нет|ли|бы|был[аои]?|может|возможно|или|пожалуй|говорит|обсудим|обсудить|думаю|кажется|просто запиши)(?=[\s,.:]|$)/iu.test(phrase)) return;

  const named = /^(.+?) (?:долж(?:ен|на)|надо|нужно|необходимо) (.+)$/iu.exec(phrase);
  if (named && !/^(?:мне|нам|я)$/iu.test(named[1])) {
    const person = recipientAtStart(named[1], c);
    if (person && !person.rest) return action(named[2], person.id, true, false);
  }

  const need = /^(?:нам )?(?:надо|нужно|необходимо),? (?:чтоб(?:ы)? )?(.+)$/iu.exec(phrase);
  const body = need?.[1] ?? phrase;
  const request = /^(?:попроси(?:те)?|давай(?:те)? попросим|попросить)[\s,:–—-]+(.+)$/iu.exec(body);
  const delegate = /^(?:давай(?:те)? (?:(?:поручим|назначим|делегируем)|(?:поставим|создадим) задачу)|поручить|поставить задачу)[\s,:–—-]+(.+)$/iu.exec(body);
  if (!need && !request && !delegate) return;
  const tail = (request?.[1] ?? delegate?.[1] ?? body).replace(/^пожалуйста,?\s+/iu, "")
    .replace(/^([а-яё]+)a(?=[\s,:–—-])/iu, "$1а");
  if (/^(?:мне|я|нам|тебе|вам|себе|самому|самой) /iu.test(tail)) return;
  const genitive = /^для /iu.test(tail);
  const context = request || genitive ? {
    ...c, people: c.people.map(p => ({ ...p, name: p.name.replace(/[а-яё]+/giu, (w, i) => objectForm(w, genitive, i > 0)) })),
  } : c;
  const assigned = assignment("поручи " + tail, context);
  if (!assigned) return;
  const subjunctive = /(?:^|[\s,])чтоб(?:ы)? /iu.test(phrase);
  const title = assigned.title.replace(/^чтоб(?:ы)? (?:он[аи]? )?/iu, "");
  return action(title, assigned.id, !!(request || delegate || assigned.id), subjunctive);
}
