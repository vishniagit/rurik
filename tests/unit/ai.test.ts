import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/db", () => ({ db: {} }));

describe("AI suggestion sanitising", () => {
  it("drops invented client ids, clamps confidence and bad dates", async () => {
    const { sanitize } = await import("@/server/ai/analyze");
    const s = sanitize(
      {
        summary: "x", category: "request", urgency: "normal",
        client: { match: "existing", clientId: "not-in-list", confidence: 1.7, name: "ООО Икс", inn: null, email: null, phone: null },
        contactPerson: null, replyDraft: null,
        actions: [
          { type: "task", title: "a", details: null, date: "завтра", time: "15", amount: -5 },
          { type: "event", title: "b", details: null, date: "2026-12-01", time: "15:00", amount: null },
          ...Array.from({ length: 6 }, (_, i) => ({ type: "note" as const, title: `n${i}`, details: null, date: null, time: null, amount: null })),
        ],
      },
      ["11111111-1111-1111-1111-111111111111"],
    );
    expect(s.client.match).toBe("new");
    expect(s.client.clientId).toBeNull();
    expect(s.client.confidence).toBeLessThanOrEqual(0.4);
    expect(s.actions).toHaveLength(5);
    expect(s.actions[0]).toMatchObject({ date: null, time: null, amount: null });
    expect(s.actions[1]).toMatchObject({ date: "2026-12-01", time: "15:00" });
  });

  it("system prompt carries company context", async () => {
    const { buildSystemPrompt } = await import("@/server/ai/analyze");
    expect(buildSystemPrompt("Мы продаём сыры")).toContain("Контекст компании от администратора:\nМы продаём сыры");
    expect(buildSystemPrompt("")).not.toContain("Контекст компании");
  });
});
