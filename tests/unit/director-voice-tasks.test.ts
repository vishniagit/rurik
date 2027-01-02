import { describe, expect, it } from "vitest";
import { command, type Card } from "@/lib/director/types";
import { confirmableSpeech, discussedTasks, taskDictation } from "@/lib/director/voice-tasks";

const ready: Card = { id:"old", n:1, title:"Сверить договор", source:"message", quote:"Сверить договор",
  kind:"task", assignee:"me", projectId:null, personal:false, date:"", time:"", direct:true, missing:[], reason:"" };
const second: Card = { ...ready, id:"new", n:2, title:"Отправить смету", date:"2027-01-03", assignee:"staff" };

describe("Разговор о поручении", () => {
  it("добавляет намерение только для свободной диктовки", () => {
    expect(taskDictation("Проверить бюджет")).toBe("Поставь мне задачу Проверить бюджет");
    for (const q of ["", "Рюрик, поставь задачу Ивану проверить смету", "Поручи Ивану проверить счёт",
      "Срок завтра в 15", "Если клиент согласится, позвонить", "Не поручай задачу", "Кому поручить?", "Давай поручим Ивану проверить счёт"]) {
      expect(taskDictation(q)).toBe(q);
    }
  });
  it("голосом подтверждаем только последнюю уточнённую карточку", () => {
    const before = [ready, {...second, date:"", missing:["Срок"]}];
    const after = [ready, second];
    const touched = discussedTasks(before, after);
    expect(confirmableSpeech(touched, after, ["old","new"])).toEqual(["new"]);
    expect(confirmableSpeech(touched, after, ["old"])).toEqual([]);
    expect(confirmableSpeech(touched, [ready,{...second, assignee:"other"}], ["new"])).toEqual([]);
    expect(discussedTasks(after, [...after])).toEqual([]);
  });
  it("изменения в старой карточке и дубли требуют ручного просмотра", () => {
    expect(discussedTasks([], [ready, {...second, similar:"found"}])).toEqual([]);
    expect(discussedTasks([], [ready, {...second, missing:["Срок"]}])).toEqual([]);
    expect(discussedTasks([], [{...ready,kind:"forget"}])).toEqual([]);
    expect(discussedTasks([], [ready,second])).toEqual([]);
    expect(discussedTasks([], [ready,{...second,kind:"fact"}])).toEqual([]);
    expect(confirmableSpeech([ready,second],[ready,second],["old","new"])).toEqual([]);
  });
  it("проверяет формат промежуточного черновика и время", () => {
    const draft = {op:"taskDraft", id:crypto.randomUUID(), title:"Сверить смету", date:"2027-01-03", time:"09:00", assignee:"me"};
    expect(command.parse(draft)).toEqual(draft);
    for (const invalid of [{title:" "},{title:"а".repeat(301)},{date:"2027-02-31"},{time:"26:00"},{id:"foreign"}]) {
      expect(command.safeParse({...draft,...invalid}).success).toBe(false);
    }
  });
});
