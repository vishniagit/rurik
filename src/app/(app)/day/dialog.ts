import { dayKey, dayTitle } from "@/app/m/dates";
import { parseTaskText } from "@/lib/ru-date";

export type DayTask = { id: string; title: string; date: string; time: string; high: boolean; delegated: boolean };
export type Meeting = { id: string; title: string; time: string; end: string; allDay: boolean };
export type Draft = { title: string; date: string; time: string; high: boolean };
export type Plan = { today: string; tasks: DayTask[]; meetings: Meeting[]; finished: string[] };
export type Proposal = { type: "create"; items: Draft[] } | { type: "done" | "move"; task: DayTask; note: string };
export type Reply = { text: string; proposal?: Proposal; focusId?: string };

const numbers = ["ноль", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять", "десять", "одиннадцать", "двенадцать", "тринадцать", "четырнадцать", "пятнадцать", "шестнадцать", "семнадцать", "восемнадцать", "девятнадцать", "двадцать"];
const ordinals = ["первую", "вторую", "третью", "четвертую", "пятую", "шестую", "седьмую", "восьмую", "девятую", "десятую"];
const clean = (s: string) => s.toLowerCase().replace(/ё/g, "е").replace(/[.,!?«»"№:]/g, " ").trim().replace(/\s+/g, " ");
const trim = (s: string) => s.replace(/^[\s,.:–—-]+|[\s,.!?]+$/g, "").replace(/\s+/g, " ");
const hour = new RegExp("(?:^|\\s)(?:в|к|до|на)\\s+(2[0-3]|[01]?\\d|" + numbers.join("|") + ")(?:[:.]([0-5]\\d)|\\s+(тридцать|пятнадцать|сорок пять|[0-5]\\d))?(?:\\s+час(?:а|ов)?)?(?:\\s+(утра|вечера|дня))?(?=$|\\s|[,!]|\\.(?!\\d))", "i");

function draft(source: string, today: string): Draft {
  let title = trim(source).replace(/^(?:(?:добавь|запиши|запланируй|создай|поставь|поставить|нужно|надо|мне|напомни|задачу|задачи|задача|дело|дела|следующая задача|на сегодня)[\s,:–—-]+)+/i, "");
  const now = new Date();
  const base = dayKey(now)===today ? now : new Date(today+"T12:00:00+03:00");
  title = title.replace(/(?:^|\s)на (сегодня|завтра|послезавтра)(?=[\s,]|$)/i," $1");
  const priority = /^(?:(?:сегодня|завтра)[, ]+)?(?:срочно|важно|важная задача|срочная задача)(?=[\s,:])/i;
  const high = priority.test(trim(title));
  if (high) title = trim(title).replace(/(?:срочно|важно|важная задача|срочная задача)[\s,:]+/i, "");
  let time = "";
  if (!/(?:через\s+|(?:на|к|до)\s+\d{1,2}\.\d{1,2}|\d{1,2}\.\d{1,2}\.\d{2,4}|\d{1,2}\s+(?:январ|феврал|март|апрел|мая|июн|июл|август|сентябр|октябр|ноябр|декабр))/i.test(title)) title = title.replace(hour, (match, h: string, digits?: string, spoken?: string, part?: string) => {
    let n = /^\d+$/.test(h) ? Number(h) : numbers.indexOf(clean(h));
    if (n < 0 || (part && n > 12)) return match;
    if (part && /вечера|дня/i.test(part) && n < 12) n += 12;
    const min = digits ?? (spoken ? ({"тридцать":"30","пятнадцать":"15","сорок пять":"45"} as Record<string,string>)[spoken.toLowerCase()] ?? spoken : "00");
    time = String(n).padStart(2, "0") + ":" + min;
    return " ";
  });
  const parsed = parseTaskText(title,base);
  const date = parsed.date ?? today;
  time = time || parsed.time || "";
  title = trim(parsed.title);
  return { title: title.charAt(0).toUpperCase() + title.slice(1), date, time, high };
}

export function preview(items: Draft[], today: string): Reply {
  const lines = items.map((d, i) => (i + 1) + ". " + d.title + " — " + (d.date === today ? "сегодня" : dayTitle(d.date, {day:"numeric",month:"long"})) + (d.time ? " в " + d.time : "") + (d.high ? ", важно" : ""));
  return { text: "Проверьте план перед сохранением.\n" + lines.join("\n"), proposal: { type:"create", items } };
}

export function change(type: "move" | "done", task: DayTask): Reply {
  const verb = type === "move" ? "Перенести на завтра" + (task.time ? " к " + task.time : "") : task.delegated ? "Передать на проверку" : "Завершить";
  return { text: verb + " «" + task.title + "»?", proposal: { type, task, note:"" } };
}

export function answer(input: string, plan: Plan, pending?: Proposal, focusId?: string): Reply {
  const raw = trim(input).replace(/^(?:рюрик|пожалуйста)[,\s]+/i, "");
  const query = clean(raw);
  const { tasks, meetings, today, finished } = plan;
  const list = (n: number) => tasks.slice(0,n).map((t,i) => (i+1) + ". " + t.title + (t.date < today ? " — просрочено" : t.time ? " — к " + t.time : "")).join("\n");
  const calendar = meetings.map(e => e.time + " — " + e.title).join("\n");
  if (/^(отмена|отмени|отменить|нет|не надо)$/.test(query)) return {text: pending ? "Отменено. Ничего не изменилось." : "Нет изменений для отмены."};
  if (/^(что дальше|с чего начать|что сначала|главное|приоритеты|что самое важное|что делать дальше)/.test(query))
    return {text: tasks.length ? "Начните с первой задачи. Учитываю просрочки, важность и срок.\n" + list(3) + "\nПосле выполнения скажите «Готово»." : "Открытых дел на сегодня нет.", focusId:tasks[0]?.id};
  if (/^(итог|отчет|что сделал|сколько сделал|как прошел день|заверши день|закончим день)/.test(query))
    return {text: "Завершено за сегодня: " + finished.length + ". Осталось с учётом просрочек: " + tasks.length + "." + (finished.length ? "\nГотово: " + finished.slice(0,6).join(", ") + "." : "") + (tasks.length ? "\n" + list(5) + "\nДля переноса скажите «Перенеси первую на завтра»." : "")};
  if (/^(какие встречи|встречи|календарь|когда встреч|покажи встреч|расписание встреч)/.test(query))
    return {text: calendar || "Сегодня в календаре нет встреч."};
  if (/^(план( на (сегодня|день))?|мой день|что (у меня |на |осталось|по плану|сегодня).*|какие (у меня )?(дела|задачи).*|покажи (план|задачи|дела).*|составь план( на день)?|доброе утро|начать день|начнем день|расписание|что на сегодня)$/.test(query))
    return {text: (tasks.length ? "Открытых задач: " + tasks.length + ".\n" + list(6) : "На сегодня нет открытых задач.") + (calendar ? "\nВстречи:\n" + calendar : "") + (!tasks.length ? "\nЧто запланируем? Можно продиктовать несколько дел через «затем»." : "")};
  const action = /^(закрой|закрыть|заверши|выполнил|выполнила|выполнено|готово|сделал|сделала|отметь выполненной|перенеси|перенести|отложи)(?:\s+|$)/.exec(query.replace(/^я /,""));
  if (action) {
    const move = /^(пере|отло)/.test(action[1]);
    if (move && !/на завтра$/.test(query)) return {text:"В чате можно перенести задачу на завтра с сохранением времени. Например, «Перенеси вторую на завтра». Другой срок можно выбрать в разделе «Задачи»."};
    const target = query.replace(/^я /,"").slice(action[0].length).replace(/(?:^| )на завтра$/, "").replace(/(?:^| )(?:задачу|задача|номер|дело)(?= |$)/g," ").trim().replace(/\s+/g," ");
    if (focusId && ["","ее","это","эту"].includes(target)) {
      const current = tasks.find(t => t.id===focusId);
      if (current) return change(move ? "move" : "done", current);
    }
    const index = /^\d+$/.test(target) ? +target : ordinals.indexOf(target) + 1 || numbers.indexOf(target);
    const matches = index >= 0 ? tasks.slice(Math.max(0,index-1),index) : target.length >= 3 ? tasks.filter(t => clean(t.title).includes(target)) : [];
    if (matches.length !== 1) return {text: (matches.length ? "Подходят несколько задач." : "Не нашёл одну подходящую задачу.") + " Укажите номер из списка, например «Заверши первую».\n" + list(6)};
    return change(move ? "move" : "done", matches[0]);
  }
  if (pending?.type === "create" && pending.items.length === 1 && /^(нет |лучше |давай |тогда )?(в |к |на |завтра|сегодня)/.test(query)) {
    const correction = draft(raw + " дело",today);
    if (correction.time || /сегодня|завтра/.test(query)) {
      const prev = pending.items[0];
      return preview([{...prev, date:/завтра|сегодня/.test(query) ? correction.date : prev.date, time:correction.time || prev.time}],today);
    }
  }
  if (pending) return {text:"Сначала подтвердите или отмените текущее изменение. Черновик можно исправить прямо в карточке.", proposal:pending};
  if (!query || /^(да|ок|хорошо|подтверждаю|сохрани|спасибо|привет|помощь|как|где|когда|сколько|зачем|кто|удали|отмени|расскажи|покажи|не)( |$)/.test(query) || /^(создай|добавь|запиши)( задач[уи])?$/.test(query) || /\?\s*$/.test(input))
    return {text:"Спросите «Что на сегодня?» или скажите «Добавь задачу проверить договор в 15:00». Для завершения назовите номер, например «Заверши вторую»."};
  const parts = raw.replace(/^(?:(?:запиши|добавь|создай) )?(?:задачи|дела|план) на (?:день|сегодня)[,:.\s]+/i,"")
    .split(/\s*(?:;|\n+|[,.]?\s+(?:затем|далее|потом|следующая задача|и еще|и ещё|а затем)[,:]?\s+|[,.]\s+(?=(?:в|к)\s+\d)|(?:^|\s)(?:первое|второе|третье|четвёртое|четвертое|пятое)[.,:]\s*)\s*/i)
    .map(p=>trim(p).replace(/^\d+[.)]\s+/,"")).filter(Boolean);
  if (parts.length > 10) return {text:"За один раз можно разобрать до десяти дел. Разделите список на два сообщения."};
  if (/(?:\d{1,2}\/\d{1,2}\/\d{2,4}|(?:в|к|до|на) (?:2[4-9]|[3-9]\d)(?::\d\d)?(?:\s|$)|\d{1,2}:[6-9]\d)/i.test(raw))
    return {text:"Не уверен в сроке. Укажите «сегодня» или «завтра» и время в формате 14:30. Другую дату можно выбрать в черновике."};
  const items = parts.map(p=>draft(p,today));
  if (!items.length || items.some(d=>!d.title || d.title.length>500)) return {text:"Укажите название каждого дела длиной до 500 символов."};
  return preview(items,today);
}
