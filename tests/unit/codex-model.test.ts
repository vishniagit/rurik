import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const spawn = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async (load) => ({ ...(await load<object>()), spawn }));
import { codexChat, codexEnabled } from "@/server/assistant/codex-model";
import { canRefine, model, reply } from "@/server/director/reply";
import { parse } from "@/lib/director/plan";
import type { Context, Entry, Project } from "@/lib/director/types";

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

it("не просит классификацию в ответе и не просит сочинять ответ при уточнении заметок", async () => {
  const outputs: string[][] = [];
  answers(input => {
    const args = spawn.mock.calls.at(-1)![1] as string[];
    const file = args[args.indexOf("--output-schema") + 1];
    outputs.push(JSON.parse(readFileSync(file, "utf8")).required);
    return input.includes("уточнения заметок") ? '{"items":[]}' : '{"answer":"Короткий ответ"}';
  });
  const answer = await reply("Что такое KPI?", ctx, undefined);
  expect(answer.answer).toContain("Короткий ответ");
  expect(sent).not.toContain("draft");
  const card = parse("Конференция партнёров", ctx, [], 0, "q", new Date()).items[0];
  expect(canRefine(card)).toBe(true);
  expect(canRefine({ ...card, manual: true })).toBe(false);
  expect(canRefine({ ...card, quote: "Только запиши эту мысль" })).toBe(false);
  expect(canRefine({ ...card, kind: "task" })).toBe(false);
  expect(await model(card.quote, "", ctx, [card])).toEqual({ answer:"", items:[] });
  expect(outputs).toEqual([["answer"],["items"]]);
});

it("выполняет две независимые части ответа параллельно, не смешивает материалы и порядок", async () => {
  const projects = ["Альфа","Омега"].map(name => ({
    id:name, name, createdBy:ctx.me, aliases:[], archived:false, members:{},
    clientId:null, dealId:null, goal:"",
  } satisfies Project));
  const records = projects.map(({name},i) => ({
    id:"doc"+i, title:"Справка", version:1, status:"confirmed", kind:"text",
    body:"Материал "+name, projectId:name,
  } as Entry));
  const starts: { payload: string; finish: () => void }[] = [];
  spawn.mockImplementation(() => {
    const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), kill:vi.fn() });
    let payload = "";
    child.stdin.on("data", part => { payload += part; }).on("end", () => {
      starts.push({payload, finish() {
        child.stdout.end(JSON.stringify({answer:payload.includes("Материал Альфа") ? "Первый" : "Второй"}));
        child.emit("close", 0);
      }});
    });
    return child;
  });
  const result = reply("Найди сведения по проектам", { ...ctx, projectId:"Альфа", projects, records }, undefined);
  await vi.waitFor(() => expect(starts).toHaveLength(2));
  for (const {payload} of starts) {
    expect(payload.includes("Материал Альфа")).not.toBe(payload.includes("Материал Омега"));
  }
  const third = codexChat("Проверка", "Короткий вопрос", 2000, "answer");
  expect(spawn).toHaveBeenCalledTimes(2);
  starts.find(x => x.payload.includes("Материал Омега"))!.finish();
  await vi.waitFor(() => expect(starts).toHaveLength(3));
  starts.find(x => x.payload.includes("Материал Альфа"))!.finish();
  starts[2].finish();
  await third;
  const completed = await result;
  expect(completed.answer).toMatch(/Первый[\s\S]+Второй/);
  expect(completed.sources.map(s=>s.id)).toEqual(["doc0","doc1"]);
});
