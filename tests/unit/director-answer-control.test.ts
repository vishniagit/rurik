import { expect, it } from "vitest";
import { abortAnswer, runAnswer } from "@/server/director/answer-control";

it("останавливает только указанную операцию и все её параллельные повторы", async () => {
  const signals: AbortSignal[] = [];
  const pending = (user: string, chat: string, id: string) => runAnswer(user, chat, id, signal => {
    signals.push(signal);
    return new Promise<void>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  });
  const others = [pending("b", "room", "op"), pending("a", "room2", "op"), pending("a", "room", "op2")];
  const target = [pending("a", "room", "op"), pending("a", "room", "op")];
  abortAnswer("a", "room", "op");
  await Promise.all(target.map(p => expect(p).rejects.toThrow("Запрос остановлен.")));
  expect(signals.map(s => s.aborted)).toEqual([false, false, false, true, true]);
  abortAnswer("b", "room", "op");
  abortAnswer("a", "room2", "op");
  abortAnswer("a", "room", "op2");
  await Promise.all(others.map(p => expect(p).rejects.toThrow("Запрос остановлен.")));
});

it("оставляет завершённые операции и их ошибки без изменений", async () => {
  const signal = await runAnswer("me", "room", "done", async signal => signal);
  abortAnswer("me", "room", "done");
  expect(signal.aborted).toBe(false);
  await expect(runAnswer("me", "room", "bad", async () => { throw Error("Нет связи"); }))
    .rejects.toThrow("Нет связи");
});
