import { expect, it } from "vitest";
import { projectForName, projectIntent } from "@/lib/director/project-intent";
import type { Project } from "@/lib/director/types";

it.each([
  ["новый проект пока назовем его тестовый ", "Тестовый"],
  ["Новый проект, пока назовём его „Тестовый“", "Тестовый"],
  ["новый проект назовем тестовый", "Тестовый"],
  ["Создай проект Тестовый", "Тестовый"],
  ["создай проект и назови его тестовый", "Тестовый"],
  ["создай и назови проект тестовый", "Тестовый"],
  ["Создать новый проект с названием „Тестовый“", "Тестовый"],
  ["Создай проект. Назови его Тестовый.", "Тестовый"],
  ["Рюрик, пожалуйста, создай мне новый проект «сайт и поддержка»!", "Сайт и поддержка"],
  ["СОЗДАЙ   ПРОЕКТ:   ERP-2027", "ERP-2027"],
  ["Создайте, пожалуйста, проект под названием “iPhone 17”", "iPhone 17"],
  ['Создай проект "eBay для бизнеса".', "eBay для бизнеса"],
  ["Заведи проект — НСИ", "НСИ"],
  ["Создай проект «1С:ERP»", "1С:ERP"],
])("выделяет одно название из команды «%s»", (text, name) => {
  expect(projectIntent(text)).toEqual({ name });
});

it.each(["Создай проект", "Создать новый проект.", "Создай проект и назови его", "Новый проект назовём «»"])(
  "при отсутствии названия просит уточнение для «%s»",
  (text) => expect(projectIntent(text)).toEqual({ name: "" }),
);

it("соблюдает лимит имени проекта, не обрезая название", () => {
  const max = "А".repeat(100);
  expect(projectIntent("Создай проект " + max)).toEqual({ name: max });
  expect(projectIntent("Создай проект " + max + "Б")).toEqual({ name: "" });
});

it.each([
  "Не создавай проект Тестовый",
  "Создай проект Тестовый не сейчас",
  "Как создать проект Тестовый?",
  "Объясни, как создать новый проект",
  "Создать проект «Тестовый»?",
  "Новый проект пока назовем его тестовый?",
  "Новый проект обсудим завтра",
  "Поставь мне задачу создать проект Тестовый",
  "Создай задачу по проекту Тестовый",
  "Создай проект договора аренды",
  "Создай проект Тестовый и поставь задачу",
  "Создай проект «А» и «Б»",
  "Создай проект «Тестовый» и назначь ответственного",
  "Создай проект Тестовый. Напомни о нём завтра",
  "Создай проект. Позвони Ивану",
  "Создай проект Тестовый\nПозвони Ивану",
  "Создай проект Тестовый; удали старый",
  "Создай проект «Недописанное название",
  "Создай проектор",
])("не принимает за создание проекта «%s»", (text) => {
  expect(projectIntent(text)).toBeNull();
});

const own: Project = {
  id: "own", name: "Новый   проект", createdBy: "me", members: {}, aliases: ["Пример"],
  goal: "", archived: false, clientId: null, dealId: null,
};
const shared: Project = { ...own, id: "shared", createdBy: "other", members: { me: "read" } };
const archived: Project = { ...own, id: "archived", archived: true };

it("сравнивает имя в NFC без учёта регистра и лишних пробелов, не используя псевдонимы", () => {
  expect(projectForName([own], "  НОВЫИ\u0306\tПроект  ", "me")).toBe(own);
  expect(projectForName([own], "Пример", "me")).toBeUndefined();
  expect(projectForName([own], "Новый", "me")).toBeUndefined();
  expect(projectForName([own], own.name, "stranger")).toBeUndefined();
});

it("предпочитает свой активный проект, затем доступный, затем архивный, не меняя список", () => {
  const projects = [archived, shared, own];
  expect(projectForName(projects, own.name, "me")).toBe(own);
  expect(projects).toEqual([archived, shared, own]);
  expect(projectForName([archived, shared], own.name, "me")).toBe(shared);
  expect(projectForName([archived], own.name, "me")).toBe(archived);
  expect(projectForName([archived], own.name, "stranger")).toBeUndefined();
});
