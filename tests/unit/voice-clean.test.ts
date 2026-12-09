import { describe, expect, it } from "vitest";
import { cleanHeard } from "@/lib/voice/clean";

describe("cleanHeard", () => {
  it("keeps what was said", () => {
    expect(cleanHeard("  Позвонить Петрову завтра в 10:00. ")).toBe("Позвонить Петрову завтра в 10:00.");
  });
  it("drops whisper's noise markers and subtitle boilerplate", () => {
    expect(cleanHeard("[музыка]")).toBe("");
    expect(cleanHeard("(вздыхает) Подготовить отчёт")).toBe("Подготовить отчёт");
    expect(cleanHeard("Продолжение следует...")).toBe("");
    expect(cleanHeard("Субтитры сделал DimaTorzok")).toBe("");
    expect(cleanHeard("Редактор субтитров А.Семкин Корректор А.Егорова")).toBe("");
  });
});
