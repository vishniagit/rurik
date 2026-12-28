import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => ({ ...(await load<object>()), spawn }));
import { codexChat, codexEnabled } from "@/server/assistant/codex-model";
import { reply } from "@/server/director/reply";
import type { Context } from "@/lib/director/types";

const ctx: Context = {
  me: "me", people: [], projects: [], projectId: null, topic: null, tasks: [], records: [],
};
let sent = "";
function answers(result: (input: string) => string, code = 0) {
  spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill: vi.fn() });
    sent = "";
    child.stdin.on("data", (d) => { sent += d; }).on("end", () => {
      child.stdout.end(result(sent));
      setTimeout(() => child.emit("close", code), 5);
    });
    return child;
  });
}
beforeEach(() => {
  vi.stubEnv("RURIK_SURFACE", "director");
  vi.stubEnv("RURIK_DIRECTOR_MODEL", "codex");
  vi.stubEnv("RURIK_LOCAL_LLM", "paused");
  vi.stubEnv("BETTER_AUTH_SECRET", "секрет");
});
afterEach(() => { vi.unstubAllEnvs(); spawn.mockReset(); });

it("работает только в кабинете и только по явной настройке", async () => {
  vi.stubEnv("RURIK_SURFACE", "crm");
  expect(codexEnabled()).toBe(false);
  await expect(codexChat("", "")).rejects.toThrow("отключён");
  vi.stubEnv("RURIK_SURFACE", "director");
  vi.stubEnv("RURIK_DIRECTOR_MODEL", "");
  expect(codexEnabled()).toBe(false);
  expect((await reply("Как провести планёрку?", ctx, undefined)).answer).toContain("нет подтверждения");
  expect(spawn).not.toHaveBeenCalled();
});
it("запускает Codex без команд, интернета, секретов и текста запроса в аргументах", async () => {
  answers(() => '{"answer":"ok","items":[]}');
  await codexChat("Правила", "Вопрос");
  const [, args, options] = spawn.mock.calls[0];
  const off = args.filter((_: string, i: number) => args[i - 1] === "--disable");
  expect(off).toEqual(expect.arrayContaining(["shell_tool", "unified_exec", "code_mode_host", "apps", "plugins", "hooks"]));
  expect(args).toEqual(expect.arrayContaining(["--ephemeral", "--ignore-user-config", "read-only", 'web_search="disabled"']));
  expect(args.join(" ")).not.toContain("Вопрос");
  expect(Object.keys(options.env).sort()).toEqual(["HOME", "NODE_ENV", "PATH"]);
});
it("скрывает телефон до отправки и возвращает его в ответе", async () => {
  answers((input) => JSON.stringify({ answer: "Звоните " + /\[ТЕЛЕФОН_1\]/.exec(input)?.[0], items: [] }));
  const result = await codexChat("Правила", "Телефон +7 912 345-67-89");
  expect(sent).not.toContain("345-67-89");
  expect(result).toEqual({ answer: "Звоните +7 912 345-67-89", items: [] });
});
it("отвечает на общий вопрос в пустом кабинете и отмечает, что материалов нет", async () => {
  answers(() => '{"answer":"Начните с целей.","items":[]}');
  const result = await reply("Как провести планёрку?", ctx, undefined);
  expect(result.answer).toContain("Ответ Codex · без материалов кабинета\nНачните с целей.");
  expect(result.sources).toEqual([]);
});
it("сообщает об отказе Codex вместо выдуманного ответа", async () => {
  answers(() => "", 1);
  expect((await reply("Как провести планёрку?", ctx, undefined)).answer).toContain("Codex не ответил");
});
