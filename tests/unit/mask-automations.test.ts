import { describe, expect, it } from "vitest";
import { createMasker, unmaskDeep } from "@/lib/ai/mask";
import { PRESETS, ruleSchema } from "@/lib/automations";

describe("personal data masking", () => {
  it("replaces phones, cards, СНИЛС and passports with stable tokens and restores them", () => {
    const m = createMasker();
    const text = "Звоните +7 (916) 123-45-67 или 8 916 123 45 67. Карта 4276 3800 1234 5679, СНИЛС 112-233-445 95, паспорт 45 12 345678. ИНН 7701234567, ОГРН 1027700132195.";
    const masked = m.mask(text);
    expect(masked).not.toMatch(/916|4276|112-233|345678/);
    expect(masked).toContain("ИНН 7701234567");
    expect(masked).toContain("ОГРН 1027700132195");
    // Same phone in two formats → same token.
    expect(masked.match(/\[ТЕЛЕФОН_1\]/g)).toHaveLength(2);
    expect(masked).toContain("[КАРТА_1]");
    expect(masked).toContain("[СНИЛС_1]");
    expect(masked).toContain("[ПАСПОРТ_1]");
    expect(m.unmask("Перезвоните на [ТЕЛЕФОН_1]")).toBe("Перезвоните на +7 (916) 123-45-67");
    expect(unmaskDeep({ a: ["[КАРТА_1]"], b: 1 }, m)).toEqual({ a: ["4276 3800 1234 5679"], b: 1 });
  });

  it("leaves numbers that only look similar", () => {
    const m = createMasker();
    const t = "Счёт 40702810900000000001, сумма 15000, БИК 044525225, номер заказа 1234567890123456";
    expect(m.mask(t)).toBe(t);
  });
});

describe("automation rules", () => {
  it("presets are valid rules", () => {
    for (const p of PRESETS) expect(ruleSchema.safeParse(p.rule).success, p.key).toBe(true);
  });
  it("rejects a rule without actions or with a bad trigger", () => {
    expect(ruleSchema.safeParse({ name: "x", enabled: true, trigger: { type: "client.created" }, actions: [] }).success).toBe(false);
    expect(ruleSchema.safeParse({ name: "x", enabled: true, trigger: { type: "deal.idle", days: 0 }, actions: [{ type: "notify", text: "a", to: "owner" }] }).success).toBe(false);
  });
});
