import type { Card, Context } from "./types";

type People = Pick<Context, "me" | "people">;

/** Ask for one answer at a time. Never suggest approving all open cards by voice. */
export function taskHint(item: Card, numbered: boolean): string {
  const missing = item.missing;
  if (item.kind !== "task" || !missing.length) return "";
  if (missing.includes("Нет права записи")) return "Выберите в карточке проект, который вы можете изменить.";
  if (missing.includes("Личная запись без проекта")) return "Для личной задачи уберите проект в карточке.";
  if (missing.includes("Проект")) return "К какому проекту относится задача? Выберите его в карточке.";
  if (missing.includes("Предмет") || missing.includes("Уточните действие")) {
    return "Что именно нужно сделать? Уточните действие в карточке.";
  }
  if (missing.includes("Формулировка")) return "Укажите в карточке задачу длиной до 300 символов.";
  if (missing.includes("Исполнитель")) {
    if (item.personal) return "Личную задачу можно назначить только себе. Проверьте карточку.";
    if (item.dialogTurn) return "Кому поручить? Назовите имя и фамилию сотрудника.";
    const start = numbered ? "Пункт " + item.n : "Исполнитель";
    return "Кому поручить? Скажите «" + start + "», затем имя и фамилию.";
  }
  if (missing.includes("Срок")) {
    if (item.dialogTurn) return item.time
      ? "На какой день поставить задачу к " + item.time + "?"
      : "Когда нужен результат? Например, «Завтра в пятнадцать».";
    const start = numbered ? "Пункт " + item.n : "Срок";
    return item.time
      ? "На какой день поставить задачу к " + item.time + "? Например, «" + start + " завтра»."
      : "Когда нужен результат? Например, «" + start + " завтра в 15».";
  }
  if (missing.includes("Похожая задача")) {
    return "Есть похожая задача. В разборе выберите «Обновить существующую» или «Создать отдельную».";
  }
  return "Проверьте недостающие данные в карточке задачи.";
}

export function taskRoute(item: Card, me: string): string {
  if (item.kind !== "task" || item.missing.length || !item.assignee) return "";
  if (item.choice === "update") return "После подтверждения обновлю существующую задачу.";
  if (item.assignee !== me) return "После подтверждения задача появится у исполнителя в CRM, а у вас — в разделе «Я поручил».";
  if (item.personal) return "После подтверждения задача появится в разделе «Личные».";
  return "После подтверждения задача появится в разделе «Мои».";
}

const date = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "long", year: "numeric",
});

function brief(value: string) {
  const text = value.replace(/\s+/gu, " ").trim();
  // The speech player counts UTF-16 units. Do not cut an emoji in half.
  return text.length > 72 ? text.slice(0, 71).replace(/[\uD800-\uDBFF]$/u, "") + "…" : text;
}

function describe(item: Card, ctx: People, numbered: boolean) {
  const index = numbered ? "Пункт " + item.n + ". " : "";
  const title = "«" + brief(item.title) + "».";
  const name = ctx.people.find(p => p.id === item.assignee)?.name;
  const assignee = item.assignee === ctx.me ? "Для вас." : name ? "Исполнитель — " + brief(name) + "." : "";
  const deadline = item.date
    ? "Срок — " + date.format(new Date(item.date + "T12:00:00+03:00")).replace(/\s+г\.$/, "") +
      (item.time ? " в " + item.time + " по Москве" : "") + "."
    : item.missing.includes("Срок") ? "" : item.choice === "update" ? "Срок без изменений." : "Без срока.";
  const next = taskHint(item, numbered) || taskRoute(item, ctx.me);
  return index + [title, assignee, deadline, next].filter(Boolean).join(" ");
}

/** Only repeat tasks introduced or revised by this turn. A follow-up keeps the
 * original card's source, and revalidation alone is not a user correction. */
export function taskDialog(items: Card[], previous: Card[], ctx: People) {
  const before = new Map(previous.map(item => [item.id, item]));
  const tasks = items.filter(item => {
    if (item.kind !== "task") return false;
    const old = before.get(item.id);
    return !old || old.kind !== item.kind || old.assignee !== item.assignee || old.date !== item.date ||
      old.time !== item.time || old.title !== item.title || old.projectId !== item.projectId ||
      old.personal !== item.personal;
  });
  if (!tasks.length) return;
  const conversational = tasks.length === 1 && !!tasks[0].dialogTurn;
  const numbered = items.length > 1 && !conversational;
  const blocker = tasks.find(item => item.missing.length);
  const prompt = blocker ? "" : conversational && tasks[0].assignee !== ctx.me
    ? "Если всё верно, скажите «Подтверждаю» или подтвердите в карточке."
    : numbered
    ? "Проверьте отмеченные пункты перед подтверждением."
    : "Проверьте карточку и подтвердите, если всё верно.";
  const visible = tasks.slice(0, 4);
  if (blocker && !visible.includes(blocker)) visible[visible.length - 1] = blocker;
  const lines = visible.map(item => describe(item, ctx, numbered));
  if (tasks.length > visible.length) lines.push("Остальные задачи проверьте в разборе.");
  if (prompt) lines.push(prompt);
  // Live conversation plays just one 400-character chunk. Ask about the
  // first blocker rather than reading a long, potentially incomplete list.
  const spoken = [numbered ? "В разборе несколько пунктов." : "", describe(blocker ?? tasks[0], ctx, numbered), prompt]
    .filter(Boolean).join(" ");
  return { text: lines.join(" "), spoken, conversational };
}
