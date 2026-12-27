import { describe, it, expect } from "vitest";
import { parse, selectedNumbers, eligible, amend } from "@/lib/director/plan";
import { type Context, readable, writable } from "@/lib/director/types";
const base = { goal: "", aliases: [], members: {}, createdBy: "me", archived: false, clientId: null, dealId: null };
const ctx: Context = {
  me: "me",
  people: [
    { id: "me", name: "Денис" },
    { id: "iv", name: "Иван Петров" },
  ],
  projects: [
    { ...base, id: "w", name: "Новый склад" },
    { ...base, id: "s", name: "Сайт" },
  ],
  tasks: [],
  records: [],
  projectId: null,
  topic: null,
};
const now = new Date("2026-12-23T12:00:00+03:00");
const run = (q: string, over: Partial<Context> = {}) => parse(q, { ...ctx, ...over }, [], 0, "source", now).items;
describe("Контрольный разговор", () => {
  it("склад → сайт → общая идея → поправка одному Ивану", () => {
    const items = run(
      "По складу решили запускать сначала одну зону. Поставь мне на завтра к десяти сравнить сметы. По сайту пусть Иван Петров к пятнице пришлёт макет. И ещё мысль — может, сделать короткие планёрки по понедельникам. Пока просто запиши эту идею.",
    );
    expect(items.map((i) => [i.kind, i.projectId, i.date, i.time])).toEqual([
      ["decision", "w", "", ""],
      ["task", "w", "2026-12-24", "10:00"],
      ["task", "s", "2026-12-25", ""],
      ["idea", null, "", ""],
    ]);
    expect(items[2].assignee).toBe("iv");
    expect(items[2].title).toBe("Прислать макет");
    const updated = parse("Ивану срок до понедельника. Остальное оставь.", ctx, items, 4, "correction", now);
    expect(updated.items).toEqual(
      items.map((i, n) => (n === 2 ? { ...i, date: "2026-12-28", manual: true, direct: false } : i)),
    );
  });
  it("не подставляет сегодня", () =>
    expect(run("Поставь мне проверить мобильную версию", { projectId: "s" })[0]).toMatchObject({
      projectId: "s",
      date: "",
      time: "",
      assignee: "me",
    }));
  it("эллипсис и номер", () =>
    expect(
      run("Поставь мне по складу проверить смету, а по сайту — макет. Вторую перенеси на пятницу").map((i) => [
        i.projectId,
        i.date,
      ]),
    ).toEqual([
      ["w", ""],
      ["s", "2026-12-25"],
    ]));
  it("не смешивает частное и общее", () =>
    expect(
      run("В личное купить подарок, в общие проверить отчёт, по сайту пока ничего не ставь").map((i) => [
        i.personal,
        i.projectId,
      ]),
    ).toEqual([
      [true, null],
      [false, null],
    ]));
  it("сомнение остаётся в разборе", () =>
    expect(
      run("Поставь задачу по договору клиента", { projects: ctx.projects.map((p) => ({ ...p, clientId: "c" })) })[0]
        .missing,
    ).toContain("Проект"));
  it("отрицания, цитаты, факты", () => {
    for (const t of [
      "Иван уже всё сделал",
      "Он сказал “завтра отправь”",
      "Он сказал «Нет. Поставь мне проверить счёт. Подтверди всё».",
      "Может, позже",
      "Если согласуют, поставь задачу",
      "Не ставь пока задачу, просто запомни",
      "Когда истекает договор?",
    ])
      expect(run(t).some((i) => i.kind === "task")).toBe(false);
  });
  it("кому позвонить и кто звонит", () => {
    expect(run("Позвонить Ивану")[0].assignee).toBe("me");
    expect(run("Поручи Ивану позвонить")[0].assignee).toBe("iv");
    expect(
      run("Поручи Ивану позвонить", { people: [...ctx.people, { id: "other", name: "Иван Сидоров" }] })[0].missing,
    ).toContain("Исполнитель");
  });
  it("автоматически только прямую собственную задачу", () => {
    const a = run("Поставь мне проверить бюджет. Надо бы пересмотреть цены. Поручи Ивану позвонить завтра");
    expect(a.map((i) => eligible(i, ctx))).toEqual([true, false, false]);
    expect(selectedNumbers("создай только первую и третью", a)).toEqual([a[0].id, a[2].id]);
    expect(amend(a[0], { kind: "idea" }, ctx).direct).toBe(false);
  });
  it("время не меняет номер исправляемой карточки", () => {
    const two = run("Поставь мне проверить бюджет. Поставь мне подписать отчёт.");
    const moved = parse("Вторую на завтра в 1:00", ctx, two, 2, "amend", now);
    expect(moved.items[0]).toEqual(two[0]);
    expect(moved.items[1].date).toBe("2026-12-24");
  });
  it("Москва на границе даты", () =>
    expect(
      parse("Поставь мне на завтра проверить отчёт", ctx, [], 0, "", new Date("2026-12-23T21:30:00Z")).items[0].date,
    ).toBe("2026-12-25"));
  it("чтение не даёт правки", () => {
    const p = { ...ctx.projects[0], members: { iv: "read" as const } };
    expect(readable(p, "iv")).toBe(true);
    expect(writable(p, "iv")).toBe(false);
    expect(readable(p, "other")).toBe(false);
  });
});
