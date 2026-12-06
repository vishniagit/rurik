import { describe, expect, it } from "vitest";
import { pickInvoice, type OpenInvoice } from "@/lib/billing/match";

const inv = (id: string, number: string, date: string, total: number, status = "sent", paid = 0): OpenInvoice =>
  ({ id, number, date, clientId: "c", total: String(total), paid: String(paid), status });

describe("pickInvoice", () => {
  it("links by number for a known payer", () => {
    expect(pickInvoice([inv("a", "15", "2026-11-01", 5000), inv("b", "16", "2026-11-02", 5000)], { numbers: ["16"], amount: 5000, date: "2026-12-01", payerKnown: true })?.id).toBe("b");
  });
  it("same number in two years: the sum decides, else no link", () => {
    const open = [inv("old", "15", "2025-03-01", 7000), inv("new", "15", "2026-03-01", 5000)];
    expect(pickInvoice(open, { numbers: ["15"], amount: 5000, date: "2026-04-01", payerKnown: true })?.id).toBe("new");
    expect(pickInvoice([inv("x", "15", "2025-03-01", 5000), inv("y", "15", "2026-03-01", 5000)], { numbers: ["15"], amount: 5000, date: "2026-04-01", payerKnown: true })).toBeNull();
  });
  it("several open invoices with the same sum and no number: no link", () => {
    const open = [inv("a", "1", "2026-10-01", 30000), inv("b", "2", "2026-11-01", 30000)];
    expect(pickInvoice(open, { numbers: [], amount: 30000, date: "2026-12-01", payerKnown: true })).toBeNull();
  });
  it("prefers the only sent invoice over drafts with the same sum", () => {
    const open = [inv("draft", "1", "2026-10-01", 30000, "draft"), inv("sent", "2", "2026-11-01", 30000)];
    expect(pickInvoice(open, { numbers: [], amount: 30000, date: "2026-12-01", payerKnown: true })?.id).toBe("sent");
  });
  it("ignores invoices issued after the payment", () => {
    expect(pickInvoice([inv("later", "9", "2026-12-10", 1000)], { numbers: [], amount: 1000, date: "2026-12-01", payerKnown: true })).toBeNull();
  });
  it("unknown payer needs number and sum", () => {
    const open = [inv("a", "7", "2026-11-01", 1000)];
    expect(pickInvoice(open, { numbers: ["7"], amount: 1000, date: "2026-12-01", payerKnown: false })?.id).toBe("a");
    expect(pickInvoice(open, { numbers: ["7"], amount: 999, date: "2026-12-01", payerKnown: false })).toBeNull();
  });
  it("partly paid invoice matches by the remaining sum", () => {
    expect(pickInvoice([inv("a", "3", "2026-11-01", 10000, "partial", 4000)], { numbers: [], amount: 6000, date: "2026-12-01", payerKnown: true })?.id).toBe("a");
  });
});
