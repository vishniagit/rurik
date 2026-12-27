import { afterEach, describe, expect, it, vi } from "vitest";
import { parse } from "@/lib/director/plan";
import type { Card, Context, Entry } from "@/lib/director/types";
import { reply } from "@/server/director/reply";

const now = new Date("2026-12-27T12:00:00+03:00");
const ctx: Context = {
  me: "me", people: [{ id: "me", name: "Денис" }, { id: "iv", name: "Иван Петров" }],
  projects: [], projectId: null, topic: null, tasks: [], records: [],
};
const draft = (text: string, items: Card[] = [], context = ctx) =>
  parse(text, context, items, Math.max(0, ...items.map(i => i.n)), "preview", now);
const entry = {
  id: "a", projectId: null, kind: "decision", title: "Согласовали бюджет", body: "",
  status: "confirmed", version: 1,
} as Entry;

describe("Адресные поправки руководителя", () => {
  const first = draft("Поставь мне проверить отчёт").items;
  it.each(["Вторую перенеси на завтра", "Исправь пункт 99 на завтра", "Перенеси пункт 2 на завтра"])(
    "не меняет последний черновик, если пункта нет — %s", text => {
      const result = draft(text, first);
      expect(result.items).toEqual(first);
      expect(result.changes).toContain("Уточните номер пункта.");
    },
  );
  it("использует сохранённый номер после удаления другого пункта", () => {
    const fourth = { ...first[0], id: "four", n: 4 };
    const result = draft("Перенеси пункт 4 на завтра в 1:00", [first[0], fourth]);
    expect(result.items).toEqual([first[0], expect.objectContaining({ n: 4, date: "2026-12-28", time: "01:00" })]);
  });
  it("создаёт задачу про срок отдельно от прошлых черновиков", () => {
    const result = draft("Поставь мне проверить срок завтра", first);
    expect(result.items).toEqual([first[0], expect.objectContaining({ kind: "task", date: "2026-12-28" })]);
  });
  it("сохраняет вопрос о сроке вопросом", () => {
    const result = draft("Какой срок завтра?", first);
    expect(result.items).toEqual(first);
    expect(result.questions).toHaveLength(1);
  });
  it.each(["Забудь про аренду гаража", "Исправь аренду гаража на бюджет"])(
    "не выбирает несвязанную запись памяти — %s", text => {
      const result = draft(text, [], { ...ctx, records: [entry] });
      expect(result.items).toEqual([]);
      expect(result.changes.join(" ")).toContain("Уточните запись");
    },
  );
  it("выбирает нужную запись по исходному тексту", () => {
    const rental = { ...entry, id: "b", title: "Аренда гаража" };
    const result = draft("Исправь аренду гаража на бюджет", [], { ...ctx, records: [entry, rental] });
    expect(result.items).toEqual([expect.objectContaining({ target: "b", title: "Бюджет" })]);
  });
  it("не привязывает задачу к проекту по устаревшей записи", () => {
    const project = {
      id: "p", name: "Офис", goal: "", aliases: [], members: {}, createdBy: "me", archived: false,
      clientId: null, dealId: null,
    };
    const records = [{ ...entry, projectId: project.id, status: "replaced" }];
    const result = draft("Поставь мне проверить бюджет", [], { ...ctx, projects: [project], records });
    expect(result.items[0].projectId).toBeNull();
  });
});

describe("Ответы в выбранном документе", () => {
  const doc = { ...entry, kind: "file", title: "Заказ.pdf", body: "Поставка задержана из-за ремонта." };
  const context = { ...ctx, document: doc, records: [doc] };
  const source = { id: "b", projectId: null, label: "Другой заказ", version: 1 };
  const last = { answer: "Поставка отменена.", sources: [source] };
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it("не читает ответ по другому проекту при смене темы", async () => {
    vi.stubEnv("RURIK_LOCAL_LLM", "0");
    const result = await reply("Прочитай ответ", { ...ctx, topic: "other" }, last);
    expect(result.answer).not.toContain(last.answer);
    expect(result.sources).toEqual([]);
  });
  it("сообщает об ограничении чтения и приводит ссылки только на прочитанные строки", async () => {
    vi.stubEnv("RURIK_LOCAL_LLM", "0");
    const long = { ...doc, body: "раз\na\nb\nc\nd\ne" };
    const result = await reply("Прочитай выбранный файл", { ...context, records: [long], document: long }, last);
    expect(result.answer).toContain("Показано начало документа.");
    expect(result.sources).toHaveLength(5);
    expect(result.sources.every(s => s.id === doc.id && s.version === doc.version)).toBe(true);
  });
  it("отвечает на новый вопрос, даже если он начинается с «почему»", async () => {
    vi.stubEnv("RURIK_LOCAL_LLM", "0");
    const result = await reply("Почему поставка задержана?", context, last);
    expect(result.answer).toContain("ремонта");
    expect(result.sources.map(s => s.id)).toEqual(["a"]);
  });
  it("не читает ответ по другому документу при смене материала", async () => {
    vi.stubEnv("RURIK_LOCAL_LLM", "0");
    const result = await reply("Прочитай документ", context, last);
    expect(result.answer).toContain("ремонта");
    expect(result.answer).not.toContain("отменена");
    expect(result.sources.map(s => s.id)).toEqual(["a"]);
  });
  it("повторяет ответ только для выбранного документа и той же версии", async () => {
    vi.stubEnv("RURIK_LOCAL_LLM", "0");
    for (const sources of [[], [source], [{ ...source, id: "a", version: 2 }]]) {
      const result = await reply("Почему?", context, { ...last, sources });
      expect(result.answer).not.toContain(last.answer);
    }
    const same = { ...last, sources: [{ ...source, id: "a" }] };
    expect((await reply("Почему?", context, same)).answer).toContain(same.answer);
    expect((await reply("Прочитай ответ", context, same)).answer).toBe(same.answer);
  });
});
