import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));

import { snoozePresets } from "@/lib/mail/labels";
import { ruleMatches } from "@/server/mail/rules";

const mail = { fromAddr: "ivan@vega.ru", fromName: "Иван Петров", to: [{ address: "info@ryurik.ru" }], subject: "Договор на консультацию", textBody: "Добрый день, нужна встреча", accountId: "a1" };

describe("правила почты", () => {
  it("все заданные условия должны выполняться, значения через «;» — любое из них", () => {
    expect(ruleMatches({ from: "vega.ru" }, mail)).toBe(true);
    expect(ruleMatches({ subject: "счёт; договор" }, mail)).toBe(true);
    expect(ruleMatches({ from: "vega.ru", body: "отмена" }, mail)).toBe(false);
    expect(ruleMatches({ to: "info@", accountId: "a1" }, mail)).toBe(true);
    expect(ruleMatches({ accountId: "a2" }, mail)).toBe(false);
  });
  it("правило без условий ничего не ловит", () => {
    expect(ruleMatches({}, mail)).toBe(false);
    expect(ruleMatches({ from: "  " }, mail)).toBe(false);
  });
});

describe("отложить", () => {
  it("понедельник в 9:00 по Москве всегда в будущем", () => {
    // Monday 29.11.2027 10:00 Moscow → next Monday
    const p = snoozePresets(new Date("2027-11-29T07:00:00Z"));
    expect(p[2].at.toISOString()).toBe("2027-12-06T06:00:00.000Z");
    expect(p[1].at.toISOString()).toBe("2027-11-30T06:00:00.000Z");
  });
});
