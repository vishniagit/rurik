import { describe, expect, it } from "vitest";
import { amend, parse, validate } from "@/lib/director/plan";
import { taskDialog, taskHint, taskRoute } from "@/lib/director/task-dialog";
import type { Card, Context } from "@/lib/director/types";

const ctx: Context = {
  me: "a", people: [{ id: "a", name: "Алексей" }, { id: "b", name: "Иван Петров" }],
  tasks: [], records: [], projects: [], projectId: null, topic: null,
};
const draft = (patch: Partial<Card> = {}): Card => validate({
  id: "card", n: 1, source: "first", quote: "Поручи Ивану Петрову проверить смету",
  title: "Проверить смету", kind: "task", reason: "", missing: [], direct: false,
  assignee: "b", personal: false, projectId: null, date: "", time: "", ...patch,
}, ctx);

describe("Уточнение поручений в разговоре", () => {
  it("принимает короткие ответы на обе подсказки в одном черновике", () => {
    const now = new Date("2027-01-02T18:00:00+03:00");
    const first = draft({ assignee: null });
    const assigned = parse("Исполнитель Иван Петров", ctx, [first], 1, "person", now);
    expect(assigned.items).toHaveLength(1);
    expect(assigned.items[0]).toMatchObject({ id: first.id, assignee: "b", missing: ["Срок"] });
    expect(taskDialog(assigned.items, [first], ctx)?.spoken).toContain("Срок завтра в 15");
    const ready = parse("Срок завтра в 15", ctx, assigned.items, 1, "deadline", now);
    expect(ready.items).toHaveLength(1);
    expect(ready.items[0]).toMatchObject({ id: first.id, assignee: "b", time: "15:00", missing: [] });
    expect(taskDialog(ready.items, assigned.items, ctx)?.spoken).toContain("Я поручил");
  });

  it("сначала спрашивает имя, затем срок, потом повторяет содержание и маршрут", () => {
    const unknown = draft({ assignee: null });
    const first = taskDialog([unknown], [], ctx)!;
    expect(first.spoken).toContain("Кому поручить?");
    expect(first.spoken).not.toContain("Когда нужен результат?");
    expect(first.text).not.toContain("Иван Петров");
    const assigned = amend(unknown, { assignee: "b" }, ctx);
    const second = taskDialog([assigned], [unknown], ctx)!;
    expect(second.text).toContain("Срок завтра в 15");
    expect(second.spoken).toContain("Иван Петров");
    expect(second.spoken).not.toContain("подтвержден");
    const dated = amend(assigned, { date: "2027-01-03", time: "15:00" }, ctx);
    const ready = taskDialog([dated], [assigned], ctx)!;
    for (const response of [ready.text, ready.spoken]) {
      expect(response).toContain("Проверить смету");
      expect(response).toContain("Иван Петров");
      expect(response).toContain("3 января 2027 в 15:00 по Москве");
      expect(response).toContain("После подтверждения");
      expect(response).toContain("в CRM");
      expect(response).toContain("Я поручил");
      expect(response).not.toMatch(/задача создана|уведомление отправлено|подтверждаю/i);
    }
    expect(ready.text).not.toContain("\n");
  });

  it("отличает личное и своё от поручения другому", () => {
    const own = draft({ assignee: ctx.me });
    const message = taskDialog([own], [], ctx)!;
    expect(message.text).toContain("Без срока.");
    expect(message.spoken).toContain("«Мои»");
    expect(taskRoute({ ...own, personal: true }, ctx.me)).toContain("«Личные»");
    expect(taskRoute({ ...own, choice: "update" }, ctx.me)).toContain("обновлю существующую");
    expect(taskRoute(draft(), ctx.me)).toBe("");
  });

  it("уточняет только изменённый пункт и не озвучивает соседний черновик", () => {
    const first = draft({ id: "other", title: "Другая задача", assignee: "a" });
    const second = draft({ n: 7 });
    const old = [first, second];
    const changed = parse("Пункт 7 завтра в 15:00", ctx, old, 7, "second", new Date("2027-01-02T22:30:00+03:00"));
    const message = taskDialog(changed.items, old, ctx)!;
    expect(message.spoken).toContain("Пункт 7.");
    expect(message.spoken).toContain("3 января 2027");
    expect(message.text).not.toContain("Другая задача");
    expect(message.text).toContain("отмеченные пункты");
    expect(taskHint(second, true)).toContain("Пункт 7 завтра в 15");
    expect(taskHint(draft({ n: 7, assignee: null }), true)).toContain("Пункт 7");
  });

  it("не объявляет создание при похожей задаче, неоднозначном проекте или неполном действии", () => {
    const item = draft({ date: "2027-01-03" });
    const duplicate = { ...item, similar: "existing", missing: ["Похожая задача"] };
    const message = taskDialog([duplicate], [], ctx)!;
    expect(message.text).toContain("Обновить существующую");
    expect(message.spoken).toContain("Создать отдельную");
    expect(message.spoken).not.toContain("После подтверждения");
    expect(taskHint({ ...item, missing: ["Проект"] }, false)).toContain("Выберите");
    expect(taskHint({ ...item, missing: ["Предмет"] }, false)).toContain("Что именно");
    expect(taskHint(draft({ time: "17:15" }), false)).toContain("На какой день поставить задачу к 17:15?");
  });

  it("при нескольких задачах голосом начинает с недостающих данных и укладывается в одну реплику", () => {
    const items = Array.from({ length: 10 }, (_, n) =>
      draft({ id: String(n), n: n + 1, date: n === 9 ? "" : "2027-01-03", title: "Звонок\n" + "📞".repeat(120) }));
    const message = taskDialog(items, [], { ...ctx, people: [{ id: "b", name: "😀".repeat(300) }] })!;
    expect(message.spoken.length).toBeLessThanOrEqual(400);
    expect(message.spoken).not.toMatch(/[\uD800-\uDFFF]/u);
    expect(message.spoken).toContain("Пункт 10 завтра в 15");
    expect(message.text).toContain("Пункт 10 завтра в 15");
    expect(message.text).not.toContain("\n");
  });

  it("не повторяет старую задачу после заметки, фоновой проверки или удаления", () => {
    const task = draft();
    const note = draft({ kind: "note", id: "note" });
    expect(taskDialog([note, task], [task], ctx)).toBeUndefined();
    expect(taskDialog([{ ...task, missing: ["Проект"] }], [task], ctx)).toBeUndefined();
    expect(taskDialog([], [task], ctx)).toBeUndefined();
  });
});
