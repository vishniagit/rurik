import { dayKey, dayTitle, hm } from "@/app/m/dates";
import { readable, type Context, type Source } from "./types";

type QuickContext = Pick<Context, "me" | "projects" | "projectId" | "document">;

// Match the complete message before splitting it into questions and actions.
// No history, documents, task content or model access are needed here.
export function quickReply(text: string, c: QuickContext, now: Date, sources?: Source[]): string | null {
  if (c.document || text.length > 160) return null;
  const q = text.trim().toLocaleLowerCase("ru-RU")
    .replace(/[ \t\u00a0]+/gu, " ")
    .replace(/[.!?…]{1,3}$/u, "").trimEnd()
    .replace(/^рюрик(?:,? |,)/u, "")
    .replace(/,? рюрик$/u, "");

  if (/^(?:привет|приветствую|здравствуй(?:те)?|доброе утро|добрый день|добрый вечер)$/u.test(q))
    return "Здравствуйте! Чем помочь?";
  if (/^(?:(?:большое )?спасибо|спасибо большое|благодарю)$/u.test(q))
    return "Пожалуйста!";
  if (/^(?:рюрик|тест|проверка связи|ты (?:тут|здесь|на связи|работаешь)|связь есть|есть связь)$/u.test(q))
    return "Я на связи. Сообщение получил.";
  if (/^(?:как тебя зовут|кто ты|кто ты такой|как твоё имя|как твое имя)$/u.test(q))
    return "Я Рюрик, ваш помощник по проектам и задачам.";
  if (/^(?:что ты (?:умеешь|можешь)|чем (?:ты )?можешь помочь|какие у тебя возможности)$/u.test(q))
    return "Могу показать план дня, найти материалы, создать проект и разобрать поручения. Попробуйте «Мой день» или «Какие задачи просрочены?».";
  if (/^(?:на каких языках (?:ты )?(?:говоришь|отвечаешь)|(?:ты )?(?:говоришь|пишешь|отвечаешь|умеешь говорить|можешь ответить) по[- ]английски|(?:ты )?(?:знаешь|понимаешь) английский(?: язык)?)$/u.test(q))
    return "С подключённым ИИ могу отвечать текстом по-русски и по-английски. Для диктовки используйте русский язык.";

  if (/^(?:который (?:сейчас )?час|сколько (?:сейчас )?времени|какое сейчас время|время)(?: в москве| по москве)?$/u.test(q))
    return `В Москве сейчас ${hm(now)}.`;
  if (/^(?:какое сегодня число|сегодня какое число|какая сегодня дата|какой сегодня день(?: недели)?|сегодняшняя дата)(?: в москве)?$/u.test(q))
    return `Сегодня по Москве ${dayTitle(dayKey(now), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`;

  const current = /^(?:какой проект (?:сейчас )?открыт|какой сейчас проект|в каком (?:мы )?проекте(?: (?:я|мы))?(?: сейчас)?|текущий проект)$/u.test(q);
  const list = /^(?:какие у меня (?:есть )?проекты|какие проекты у меня(?: есть)?|мои проекты|покажи мои проекты|список моих проектов)$/u.test(q);
  if (!current && !list) return null;
  if (c.projectId) {
    const project = c.projects.find((p) => p.id === c.projectId && readable(p, c.me));
    if (!project) return "Этот проект недоступен. Обновите список проектов.";
    const opened = `Открыт проект «${project.name}»${project.archived ? " из архива" : ""}.`;
    return list ? opened + " Чтобы увидеть все проекты, нажмите на его название вверху." : opened;
  }
  if (current) return "Открыт общий чат. Проект не выбран.";
  const active = c.projects.filter((p) => !p.archived && readable(p, c.me));
  if (!active.length) return "Доступных активных проектов пока нет.";
  const lines = active.slice(0, 12).map((p) => {
    // A project shared today can become inaccessible later. Recheck the
    // displayed names when loading this turn, searching or quoting its answer.
    sources?.push({ id: p.id, projectId: p.id, label: p.name, projectName: true, version: 1 });
    return "• " + p.name;
  });
  if (active.length > lines.length) lines.push("Все проекты доступны в меню «Общий чат».");
  return [`Активные проекты · ${active.length}`, ...lines].join("\n");
}
