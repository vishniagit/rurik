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
