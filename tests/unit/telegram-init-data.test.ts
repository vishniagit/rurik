import { describe, expect, it } from "vitest";
import { signInitData, verifyInitData } from "@/lib/telegram/init-data";

const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const now = Date.UTC(2026, 11, 9, 12, 0, 0);
const fields = (over: Record<string, string> = {}) => ({
  auth_date: String(Math.floor(now / 1000) - 60), query_id: "AAHdF6IQAAAAAN0XohDhrOrc",
  user: JSON.stringify({ id: 555001, first_name: "Админ", username: "admin_tg" }), signature: "c2lnbmF0dXJl", ...over,
});

describe("verifyInitData", () => {
  it("accepts data signed for this bot, keeping `signature` in the checked string", () => {
    const v = verifyInitData(signInitData(fields(), TOKEN), TOKEN, 3600, now);
    expect(v?.user.id).toBe(555001);
    expect(v?.hash).toMatch(/^[0-9a-f]{64}$/);
  });
  it("rejects another bot's signature, a changed field and a missing hash", () => {
    expect(verifyInitData(signInitData(fields(), "987:other"), TOKEN, 3600, now)).toBeNull();
    const tampered = signInitData(fields(), TOKEN).replace("555001", "555002");
    expect(verifyInitData(tampered, TOKEN, 3600, now)).toBeNull();
    expect(verifyInitData(new URLSearchParams(fields()).toString(), TOKEN, 3600, now)).toBeNull();
  });
  it("rejects stale and future launch data", () => {
    expect(verifyInitData(signInitData(fields({ auth_date: String(Math.floor(now / 1000) - 7200) }), TOKEN), TOKEN, 3600, now)).toBeNull();
    expect(verifyInitData(signInitData(fields({ auth_date: String(Math.floor(now / 1000) + 600) }), TOKEN), TOKEN, 3600, now)).toBeNull();
  });
  it("rejects data without a user", () => {
    const rest: Record<string, string> = { ...fields() };
    delete rest.user;
    expect(verifyInitData(signInitData(rest, TOKEN), TOKEN, 3600, now)).toBeNull();
  });
});
