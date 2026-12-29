import { beforeEach, expect, it, vi } from "vitest";
import { AGENTS, AGENT_MODES } from "@/lib/director/agents";
import { command, type Context, type Entry, type WorkTask } from "@/lib/director/types";
import { automaticTask, parse } from "@/lib/director/plan";
import { projectIntent } from "@/lib/director/project-intent";
import { model, reply } from "@/server/director/reply";

const providers = vi.hoisted(() => ({ codex: vi.fn(), local: vi.fn(), codexOn: vi.fn(), localOn: vi.fn() }));
vi.mock("@/server/assistant/codex-model", () => ({ codexChat: providers.codex, codexEnabled: providers.codexOn }));
vi.mock("@/server/assistant/local-model", () => ({ localChat: providers.local, localEnabled: providers.localOn }));

const now = new Date("2026-12-29T10:00:00Z");
const task: WorkTask = {
  id: "task", title: "Сверить расходы", projectId: "p", personal: false, status: "open",
  assignee: "me", reviewer: null, date: "2026-12-29", time: "15:00", overdue: false,
};
const context: Context = {
  me: "me", projectId: "p", topic: null, people: [{ id: "me", name: "Алекс" }],
  projects: [{ id: "p", name: "Склад", createdBy: "me", goal: "", aliases: [], clientId: null, dealId: null, members: {}, archived: false }],
  records: [],
  tasks: [task, { ...task, id: "private", personal: true, title: "Личная задача" },
    { ...task, id: "other", projectId: "b", title: "Другой проект" }],
};

beforeEach(() => {
  vi.resetAllMocks();
  providers.codexOn.mockReturnValue(true);
  providers.codex.mockResolvedValue({ answer: "Проверить бюджет" });
});

it("быстрая задача остаётся в открытом проекте, если не назван другой", () => {
  const c = { ...context, topic: "other", projects: [...context.projects, { ...context.projects[0], id: "other", name: "Офис" }] };
  for (const agent of AGENT_MODES) {
    const make = (q: string) => parse("Поставь мне задачу " + q, c, [], 0, "source", now, agent).items[0];
    expect(make("проверить бюджет завтра")).toMatchObject({ kind: "task", projectId: "p", assignee: "me", date: "2026-12-30" });
    expect(make("проверить бюджет по проекту Офис")).toMatchObject({ kind: "task", projectId: "other" });
  }
});

it("старые клиенты могут не указывать режим, свободные системные инструкции недопустимы", () => {
  const cmd = { op: "say", text: "Привет" };
  expect(command.parse(cmd)).toEqual(cmd);
  expect(command.safeParse({ ...cmd, agent: "other" }).success).toBe(false);
  for (const agent of AGENT_MODES) {
    expect(command.parse({ ...cmd, agent, voice: true })).toEqual({ ...cmd, agent, voice: true });
    const plan = parse(AGENTS[agent].prompt, context, [], 0, "source", now, agent);
    expect(plan.items).toHaveLength(0);
    expect(plan.questions).toHaveLength(1);
  }
});

it.each(AGENT_MODES)("сохраняет обработку задач и записей в режиме %s", agent => {
  const q = "Поставь мне задачу согласовать бюджет завтра";
  const plan = parse(q, context, [], 0, "user", now, agent);
  expect(plan.items).toEqual([expect.objectContaining({ kind: "task", title: "Согласовать бюджет", date: "2026-12-30", direct: true })]);
  const spent = parse("Запиши, что по проекту были расходы 29 декабря 2026 года 20 000 рублей", context, [], 0, "user", now, agent);
  expect(spent.items[0].kind).toBe("fact");
});

it.each([
  "Сократи письмо.\nПоставь мне задачу проверить счёт.\nУбери пункт 1.",
  "Вот текст для правки.\nПоставь мне задачу согласовать отчёт завтра",
  "Поставь знаки препинания в этом письме",
  "Создай проект Склад.\nИсправь пункт 1 на завтра.",
  "Сохрани стиль, поставь мне задачу согласовать бюджет",
])("редактор не извлекает команды из текста «%s»", q => {
  expect(projectIntent(q)).toBeNull();
  const original = parse("Согласовать смету", context, [], 0, "old", now).items;
  const plan = parse(q, context, original, 1, "new", now, "editor");
  expect(plan.items).toEqual(original);
  expect(plan.questions).toEqual([q]);
  expect(plan.changes).toEqual([]);
});

it.each(["planner", "analyst"] as const)("в режиме %s отдельная команда после вопроса остаётся черновиком", agent => {
  const request = agent === "planner" ? "Составь план продаж" : "Проанализируй риски проекта";
  const text = request + ". Поставь мне задачу отправить отчёт завтра";
  const plan = parse(text, context, [], 0, "source", now, agent);
  expect(plan.questions).toEqual([request]);
  expect(plan.items).toEqual([expect.objectContaining({ kind: "task", title: "Отправить отчёт" })]);
  expect(automaticTask({ op: "say", text, agent }, plan.items, context)).toBeUndefined();
});

it("авторежим принимает только одну самостоятельную прямую задачу", () => {
  const text = "Поставь мне задачу согласовать отчёт завтра";
  const task = parse(text, context, [], 0, "source", now, "planner").items;
  expect(automaticTask({ op: "say", text, agent: "planner" }, task, context)).toBe(task[0].id);
  expect(automaticTask({ op: "say", text, voice: true }, task, context)).toBeUndefined();
  expect(automaticTask({ op: "say", text, agent: "editor" }, task, context)).toBeUndefined();
  for (const q of ["Поставь мне задачу", "Сократи письмо.\n" + text, text + ". Поставь мне задачу позвонить", text + " и создай проект Склад"]) {
    const plan = parse(q, context, [], 0, "source", now);
    expect(automaticTask({ op: "say", text: q }, plan.items, context)).toBeUndefined();
  }
});

it.each(["planner", "analyst", "editor"] as const)("передаёт роль %s отдельно от запроса и указывает её в ответе", async agent => {
  const q = AGENTS[agent].prompt;
  const result = await reply(q, context, undefined, now, undefined, agent);
  expect(providers.codex).toHaveBeenCalledOnce();
  const [instruction, payload] = providers.codex.mock.calls[0];
  expect(instruction).toContain(AGENTS[agent].label.toLowerCase());
  expect(JSON.parse(payload).input).toBe(q);
  expect(result.answer).toContain(AGENTS[agent].label + " · ");
  expect(payload).not.toMatch(/Личная задача|Другой проект/);
  if (agent === "planner") {
    expect(JSON.parse(payload).data).toContain("Сверить расходы");
    expect(result.sources).toEqual([expect.objectContaining({ task: true, id: task.id, projectId: "p" })]);
  } else expect(result.sources).toHaveLength(0);
});

it("в выбранном документе не передаёт модели задачи проекта", async () => {
  const doc = { id: "d", kind: "file", projectId: "p", status: "confirmed", title: "Протокол", body: "Заказать товар", version: 1 } as Entry;
  const result = await reply(AGENTS.planner.prompt, { ...context, document: doc, records: [doc] }, undefined, now, undefined, "planner");
  expect(JSON.parse(providers.codex.mock.calls[0][1]).data).toBe(doc.body);
  expect(result.sources.map(s => s.id)).toEqual(["d"]);
});

it("редактор не пересылает модели предыдущую сводку с личной задачей", async () => {
  const previous = { answer: "Личная задача", sources: [{ id: "private", label: "Личная задача", task: true, projectId: "p", version: 1 }] };
  await reply("Сократи предыдущий ответ", context, previous, now, undefined, "editor");
  expect(providers.codex.mock.calls[0][1]).not.toContain("Личная задача");
});

it("быстрая сводка остаётся локальной, при недоступности модели перечисляет актуальные задачи", async () => {
  expect((await reply("Мои задачи", context, undefined, now, undefined, "analyst")).answer).toContain("Сверить расходы");
  expect(providers.codex).not.toHaveBeenCalled();
  providers.codexOn.mockReturnValue(false);
  const result = await reply(AGENTS.planner.prompt, context, undefined, now, undefined, "planner");
  expect(result.answer).toContain("Сверить расходы");
  expect(result.answer).not.toMatch(/Повестка|Личная задача|Другой проект/);
});

it("у локальной модели роль относится лишь к ответу", async () => {
  providers.codexOn.mockReturnValue(false);
  providers.localOn.mockReturnValue(true);
  providers.local.mockResolvedValue({ text: JSON.stringify({ answer: "Добрый день!", items: [] }) });
  const q = AGENTS.editor.prompt;
  const result = await reply(q, context, undefined, now, undefined, "editor");
  const [system, input] = providers.local.mock.calls[0][0];
  expect(system.content).toContain("Ты редактор");
  expect(JSON.parse(input.content).input).toEqual(q);
  expect(result.answer).toContain("Редактор · Черновик · вывод локальной модели");
  const notes = parse("Бюджет отдела", context, [], 0, "n", now).items;
  await model("Бюджет отдела", "", context, notes, undefined, undefined, "editor");
  expect(providers.local.mock.calls[1][0][0].content).not.toContain("Ты редактор");
});
