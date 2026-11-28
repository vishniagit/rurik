import { describe, expect, it } from "vitest";
import { buildIcs, parseIcs } from "@/server/calendar/ics";

const INVITE = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "BEGIN:VEVENT", "UID:abc-123@example.com",
  "DTSTART;TZID=Europe/Moscow:20261203T150000", "DTEND;TZID=Europe/Moscow:20261203T160000",
  "SUMMARY:Дегустация\\, новая линейка", "LOCATION:Москва\\, Тверская 1",
  "DESCRIPTION:Обсудить цены\\nи сроки", "END:VEVENT",
  "BEGIN:VEVENT", "UID:day-1", "DTSTART;VALUE=DATE:20261210", "SUMMARY:Выставка", "END:VEVENT", "END:VCALENDAR",
].join("\r\n");

describe("ics", () => {
  it("parses timed (TZID → Moscow) and all-day events with escapes", () => {
    const [a, b] = parseIcs(INVITE);
    expect(a.summary).toBe("Дегустация, новая линейка");
    expect(a.location).toBe("Москва, Тверская 1");
    expect(a.description).toBe("Обсудить цены\nи сроки");
    expect(a.start.toISOString()).toBe("2026-12-03T12:00:00.000Z");
    expect(a.end.toISOString()).toBe("2026-12-03T13:00:00.000Z");
    expect(b.allDay).toBe(true);
    expect(b.end.getTime() - b.start.getTime()).toBe(86_400_000);
  });
  it("builds a feed that round-trips and folds long lines", () => {
    const ics = buildIcs("Рюрик", [{ id: "e1", title: "Встреча; важно", description: "x".repeat(200), location: null,
      startAt: new Date("2026-12-03T12:00:00Z"), endAt: new Date("2026-12-03T13:00:00Z"), allDay: false, updatedAt: new Date() }]);
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75)).toBe(true);
    const [e] = parseIcs(ics);
    expect(e.summary).toBe("Встреча; важно");
    expect(e.start.toISOString()).toBe("2026-12-03T12:00:00.000Z");
  });
});

describe("ics time zones and recurrence math", () => {
  it("converts TZID=Asia/Yekaterinburg and Windows zone names correctly", () => {
    const [e] = parseIcs(["BEGIN:VEVENT", "DTSTART;TZID=Asia/Yekaterinburg:20261201T100000", "SUMMARY:x", "END:VEVENT"].join("\r\n"));
    expect(e.start.toISOString()).toBe("2026-12-01T05:00:00.000Z");
    const [w] = parseIcs(["BEGIN:VEVENT", 'DTSTART;TZID="Russian Standard Time":20261201T100000', "SUMMARY:x", "END:VEVENT"].join("\r\n"));
    expect(w.start.toISOString()).toBe("2026-12-01T07:00:00.000Z");
  });
  it("multi-day all-day event keeps its last day in the feed", () => {
    const ics = buildIcs("x", [{ id: "a", title: "Выставка", description: null, location: null, allDay: true,
      startAt: new Date("2026-11-30T21:00:00Z"), endAt: new Date("2026-12-03T20:59:00Z"), updatedAt: new Date() }]);
    expect(ics).toContain("DTSTART;VALUE=DATE:20261201");
    expect(ics).toContain("DTEND;VALUE=DATE:20261204");
  });
  it("monthly recurrence clamps to the month end", async () => {
    const { nextOccurrence } = await import("@/lib/validation/crm");
    const jan31 = new Date("2027-01-31T09:00:00Z"); // 12:00 MSK
    expect(nextOccurrence(jan31, "monthly").toISOString()).toBe("2027-02-28T09:00:00.000Z");
    expect(nextOccurrence(new Date("2026-12-04T09:00:00Z"), "weekdays").toISOString()).toBe("2026-12-07T09:00:00.000Z"); // Fri → Mon
  });
  it("csv export neutralises formulas but keeps phone numbers", async () => {
    const { toCsv } = await import("@/lib/csv");
    const out = toCsv([['=HYPERLINK("http://evil","x")', "+7 900 123-45-67", "@cmd"]]);
    expect(out).toContain(`"'=HYPERLINK(""http://evil"",""x"")"`);
    expect(out).toContain(";+7 900 123-45-67;");
    expect(out).toContain("'@cmd");
  });
});
