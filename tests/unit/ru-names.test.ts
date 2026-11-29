import { describe, expect, it } from "vitest";
import { bestMention, mentionScore } from "@/lib/ru-names";

const rows = [{ name: "ООО Василёк" }, { name: "ИП Васильков" }, { name: "Ромашка Тест" }, { name: "Сырный Двор" }, { name: "ООО «Ромашка»" }];
const pick = (t: string) => bestMention(t, rows)?.name ?? null;

describe("client mentioned in a phrase", () => {
  it("follows case endings and fleeting vowels without confusing similar names", () => {
    expect(pick("позвонить Васильку")).toBe("ООО Василёк");
    expect(pick("позвонить Василькову")).toBe("ИП Васильков");
    expect(pick("отправить счёт Ромашке")).toBe("ООО «Ромашка»");
    expect(pick("встреча с Сырным Двором")).toBe("Сырный Двор");
    expect(pick("Ромашка Тест: уточнить объём")).toBe("Ромашка Тест");
  });
  it("does not guess", () => {
    expect(pick("проверить склад")).toBeNull();
    expect(mentionScore("купить ромашковый чай", "ООО «Ромашка»")).toBe(0);
    expect(bestMention("позвонить в Альфу", [{ name: "Альфа" }, { name: "ООО Альфа" }])).toBeNull();
  });
});
