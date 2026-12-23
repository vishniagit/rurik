import { beforeEach, expect, it, vi } from "vitest";
import { saveTelegram } from "@/app/(app)/settings/integrations/actions";

const mocks = vi.hoisted(() => ({
  requireRole: vi.fn(), check: vi.fn(), read: vi.fn(), write: vi.fn(),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ requireRole: mocks.requireRole }));
vi.mock("@/lib/integrations/anthropic", () => ({}));
vi.mock("@/lib/integrations/domain", () => ({}));
vi.mock("@/lib/integrations/telegram", () => ({ checkTelegram: mocks.check }));
vi.mock("@/lib/settings/store", () => ({
  getSetting: mocks.read, setSetting: mocks.write,
  checkStatus: (ok: boolean, message: string) => ({ ok, message, at: "2026-12-23" }),
}));

const fake = (letter: string) => "10000:" + letter.repeat(32);
function submit(token: string) {
  const form = new FormData();
  form.set("token", token);
  return saveTelegram(null, form);
}
beforeEach(() => {
  vi.resetAllMocks();
  mocks.requireRole.mockResolvedValue({ id: "admin" });
  mocks.read.mockImplementation(async (key: string) => ({
    secret: { token: fake(key === "telegram" ? "a" : "b") },
  }));
});
it("не позволяет подключить клиентского бота для сотрудников", async () => {
  expect((await submit(fake("b"))).fieldErrors?.token).toBeTruthy();
  expect(mocks.check).not.toHaveBeenCalled();
  expect(mocks.write).not.toHaveBeenCalled();
});
it("не меняет действующее подключение, если Telegram не подтвердил токен", async () => {
  mocks.check.mockResolvedValue({ ok: false, message: "Недоступен" });
  expect((await submit(fake("c"))).ok).toBe(false);
  expect(mocks.write).not.toHaveBeenCalled();
});
it("проверяет права и сохраняет подтверждённый токен только как секрет бота сотрудников", async () => {
  mocks.check.mockResolvedValue({ ok: true, username: "test_bot", name: "Test", message: "OK" });
  const result = await submit(fake("c"));
  expect(result.ok).toBe(true);
  expect(mocks.requireRole).toHaveBeenCalledWith("admin");
  expect(mocks.write).toHaveBeenCalledWith("telegram", expect.objectContaining({ botUsername: "test_bot" }), { token: fake("c") }, "admin");
  expect(JSON.stringify(result)).not.toContain(fake("c"));
});
