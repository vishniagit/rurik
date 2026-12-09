import { describe, expect, it } from "vitest";
import { flowOf, isDelegated, timesRu } from "@/lib/task-flow";

const base = { status: "open", reviewBy: "boss", assigneeId: "worker", isPrivate: false, ackAt: null, result: null, reviewNote: null, returnedCount: 0, postponements: [] };

describe("task flow", () => {
  it("a delegated task is finished by its assignee with a result and checked by whoever set it", () => {
    expect(isDelegated(base)).toBe(true);
    expect(flowOf(base, "worker", false)).toMatchObject({ finishWithResult: true, canAck: true, needsAck: true, canReview: false });
    expect(flowOf({ ...base, status: "review" }, "boss", false).canReview).toBe(true);
    expect(flowOf({ ...base, status: "review" }, "someone", true).canReview).toBe(true);
    expect(flowOf({ ...base, status: "review" }, "someone", false).canReview).toBe(false);
  });
  it("own and personal tasks are not delegated", () => {
    expect(isDelegated({ ...base, reviewBy: null })).toBe(false);
    expect(isDelegated({ ...base, reviewBy: "worker" })).toBe(false);
    expect(isDelegated({ ...base, isPrivate: true })).toBe(false);
    expect(flowOf({ ...base, reviewBy: null }, "worker", false)).toMatchObject({ finishWithResult: false, needsAck: false });
  });
  it("counts postponements and keeps the last reason", () => {
    const p = (reason: string | null) => ({ at: "2026-12-09T10:00:00.000Z", from: null, to: null, by: "worker", reason });
    expect(flowOf({ ...base, postponements: [p("a"), p("b")] }, "boss", false)).toMatchObject({ postponed: 2, lastReason: "b" });
  });
  it("says «раз» and «раза» right", () => {
    expect([1, 2, 4, 5, 11, 12, 21, 22].map(timesRu)).toEqual(["1 раз", "2 раза", "4 раза", "5 раз", "11 раз", "12 раз", "21 раз", "22 раза"]);
  });
});
