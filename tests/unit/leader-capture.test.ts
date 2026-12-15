import { expect, it } from "vitest";
import { parseMagic } from "@/lib/magic";
import { captureTitle, clientMatches, splitMemory } from "@/lib/telegram/capture";
import { parseVoice } from "@/lib/voice/rules";

it("keeps dates inside facts without turning them into a task deadline", () => {
  const clients = [{ id: "c", name: "Ромашка" }];
  const [note] = parseMagic("Запомни по Ромашке: звонить в пятницу в 16:00", [], clients, "m");
  expect(note).toMatchObject({ kind: "note", clientId: "c", title: "Звонить в пятницу в 16:00", date: "", time: "" });
  expect(parseVoice("Рюрик, запомни по Ромашке: звонить в пятницу в 16:00")).toMatchObject({
    intent: "note",
    rest: "по Ромашке: звонить в пятницу в 16:00",
  });
  expect(parseVoice("Сохрани в память, оплата в четверг").intent).toBe("note");
  expect(parseVoice("Запомнили условия договора").intent).toBe("unknown");
});

it("requires a separator and preserves multiline content", () => {
  expect(splitMemory("  Бета | Часы: 10:00–15:00\nТолько по будням")).toEqual({
    name: "Бета",
    text: "Часы: 10:00–15:00\nТолько по будням",
  });
  expect(splitMemory("Бета")).toBeNull();
  expect(splitMemory("Бета |  ")).toBeNull();
  expect(captureTitle("А🔑БВ", 3)).toBe("А🔑…");
});

it("never silently picks the first of several clients", () => {
  const rows = [
    { name: "Ёлка", inn: "001" },
    { name: "Елка", inn: "002" },
    { name: "Елка плюс", inn: null },
  ];
  expect(clientMatches(rows, "«ЕЛКА»")).toEqual(rows.slice(0, 2));
  expect(clientMatches(rows, "002")).toEqual([rows[1]]);
  expect(clientMatches(rows, "ел")).toEqual(rows);
  expect(clientMatches(rows, " ")).toEqual([]);
});
