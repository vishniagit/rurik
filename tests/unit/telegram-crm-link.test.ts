import type { Api, Bot } from "grammy";
import { afterEach, expect, it, vi } from "vitest";
import { registerCrmLink, syncMenuButtons } from "@/server/telegram/miniapp";

vi.mock("@/lib/queue", () => ({ enqueue: vi.fn() }));
vi.mock("@/db", () => ({
  db: { select: () => ({ from: () => ({ where: async () => [{ chatId: 42 }] }) }) },
}));

afterEach(() => { vi.unstubAllEnvs(); });

function commandHandler() {
  const command = vi.fn();
  registerCrmLink({ command } as unknown as Bot);
  const [names, run] = command.mock.calls[0];
  expect(names).toEqual(["app", "m"]);
  return run;
}

it("бот сотрудников открывает CRM обычной ссылкой из /app и старой команды /m", async () => {
  vi.stubEnv("APP_URL", "https://crm.example.test/");
  const reply = vi.fn();
  await commandHandler()({ reply });
  expect(reply.mock.calls[0][1].reply_markup.inline_keyboard).toEqual([
    [{ text: "Открыть CRM", url: "https://crm.example.test/dashboard" }],
  ]);
});

it("для локального HTTP-адреса отправляет ссылку на главную страницу CRM", async () => {
  vi.stubEnv("APP_URL", "http://localhost:3000");
  const reply = vi.fn();
  await commandHandler()({ reply });
  expect(reply).toHaveBeenCalledWith("Открыть CRM в браузере: http://localhost:3000/dashboard");
});

it("при синхронизации снимает прежнюю кнопку Mini App", async () => {
  const setChatMenuButton = vi.fn().mockResolvedValue(true);
  await syncMenuButtons({ setChatMenuButton } as unknown as Api);
  expect(setChatMenuButton).toHaveBeenCalledWith({ chat_id: 42, menu_button: { type: "default" } });
});
