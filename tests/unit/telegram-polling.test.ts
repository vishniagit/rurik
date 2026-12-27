import type { Bot } from "grammy";
import { afterEach, expect, it, vi } from "vitest";
import { TeamPolling } from "@/server/telegram/polling";
import { checkTelegram } from "@/lib/integrations/telegram";

const http = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/integrations/http", () => ({ httpFetch: http, networkErrorMessage: () => "Нет связи." }));

function fakeBot() {
  const hook = vi.fn().mockResolvedValue({ url: "" });
  let running = false;
  let end!: () => void;
  let fail!: (e: Error) => void;
  const start = vi.fn((options: { onStart: () => void }) => {
    running = true;
    options.onStart();
    return new Promise<void>((resolve, reject) => {
      end = () => { running = false; resolve(); };
      fail = (error) => { running = false; reject(error); };
    });
  });
  const stop = vi.fn(async () => { running = false; });
  const client = { api: { getWebhookInfo: hook }, start, stop, isRunning: () => running } as unknown as Bot;
  return { client, hook, start, stop, end: () => end(), fail: () => fail(new Error("private-error")) };
}
const settings = () => Promise.resolve({ token: "fixture", proxy: null });
const menu = () => Promise.resolve();
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => undefined);
afterEach(() => {
  http.mockReset();
  vi.restoreAllMocks();
});

it("повторяет запуск после тайм-аута и завершения цикла без изменения настроек", async () => {
  const warn = quiet();
  const a = fakeBot(), b = fakeBot(), c = fakeBot(), d = fakeBot();
  a.hook.mockRejectedValue(new Error("private-error"));
  const build = vi.fn().mockReturnValueOnce(a.client).mockReturnValueOnce(b.client).mockReturnValueOnce(c.client).mockReturnValueOnce(d.client);
  const team = new TeamPolling(settings, build, menu);
  await team.sync();
  expect(team.running).toBeNull();
  await team.sync();
  expect(team.running).toBe(b.client);
  b.fail();
  await Promise.resolve();
  expect(team.running).toBeNull();
  await team.sync();
  expect(team.running).toBe(c.client);
  c.end();
  await team.sync();
  expect(team.running).toBe(d.client);
  expect(JSON.stringify(warn.mock.calls)).not.toContain("private-error");
});

it("не создаёт второй цикл при параллельной синхронизации, медленном запуске и обновлении меню", async () => {
  const a = fakeBot();
  const build = vi.fn().mockReturnValue(a.client);
  let release!: () => void;
  a.hook.mockReturnValue(new Promise((resolve) => { release = () => resolve({ url: "" }); }));
  const team = new TeamPolling(settings, build, () => new Promise(() => {}));
  await Promise.all([team.sync(), team.sync()]);
  expect(team.running).toBeNull();
  expect(team.client).toBe(a.client);
  await team.sync();
  release();
  await Promise.resolve();
  expect(team.running).toBe(a.client);
  await team.sync();
  expect(build).toHaveBeenCalledTimes(1);
  expect(a.start).toHaveBeenCalledTimes(1);
  expect(a.start).toHaveBeenCalledWith(expect.objectContaining({ drop_pending_updates: false }));
});

it("смена прокси останавливает прежний цикл, запоздалый выход старого бота не сбрасывает новый", async () => {
  const a = fakeBot(), b = fakeBot();
  const build = vi.fn().mockReturnValueOnce(a.client).mockReturnValueOnce(b.client);
  const read = vi.fn().mockResolvedValueOnce(await settings()).mockResolvedValueOnce({ token:"fixture", proxy:"http://proxy.invalid" }).mockResolvedValueOnce({ token:null, proxy:null });
  const team = new TeamPolling(read,build,menu);
  await team.sync();
  await team.sync();
  expect(a.stop).toHaveBeenCalledOnce();
  a.end();
  await Promise.resolve();
  expect(team.running).toBe(b.client);
  await team.sync();
  expect(b.stop).toHaveBeenCalledOnce();
  expect(team.client).toBeNull();
});

it("не перехватывает сообщения при активном webhook и не запускает отключённого бота", async () => {
  quiet();
  const a = fakeBot();
  a.hook.mockResolvedValue({url:"https://other.invalid/private"});
  const team = new TeamPolling(settings, () => a.client, menu);
  await team.sync();
  expect(a.start).not.toHaveBeenCalled();
  expect(team.running).toBeNull();
  let release!: () => void;
  a.hook.mockReturnValue(new Promise((resolve) => { release = () => resolve({url:""}); }));
  const read = vi.fn().mockResolvedValueOnce(await settings()).mockResolvedValueOnce({ token:null, proxy:null });
  const slow = new TeamPolling(read, () => a.client, menu);
  await slow.sync();
  await slow.sync();
  release();
  await Promise.resolve();
  expect(a.start).not.toHaveBeenCalled();
});

const identity = () => Response.json({ok:true,result:{is_bot:true,id:123,username:"test_bot",first_name:"Test"}});
it("проверяет данные бота и webhook через один прокси без перенаправлений", async () => {
  http.mockResolvedValueOnce(identity()).mockResolvedValueOnce(Response.json({ok:true,result:{url:""}}));
  expect(await checkTelegram("123:fixture","http://proxy.invalid",true)).toMatchObject({ok:true,username:"test_bot"});
  expect(http.mock.calls.map(([url]) => url.split("/").at(-1))).toEqual(["getMe","getWebhookInfo"]);
  for (const [,init,opts] of http.mock.calls) {
    expect(init.redirect).toBe("error");
    expect(opts.proxyUrl).toBe("http://proxy.invalid");
  }
});
it("отклоняет чужой идентификатор, активный webhook и неполные ответы", async () => {
  http.mockResolvedValueOnce(identity()).mockResolvedValueOnce(identity())
    .mockResolvedValueOnce(Response.json({ok:true,result:{url:"https://other.invalid/private"}}))
    .mockResolvedValueOnce(new Response("private-error",{status:502}));
  expect((await checkTelegram("321:fixture",null,true)).ok).toBe(false);
  const r = await checkTelegram("123:fixture",null,true);
  expect(r.message).toMatch(/webhook/);
  expect(r.message).not.toContain("private");
  expect((await checkTelegram("123:fixture",null,true)).message).toContain("502");
});
it("различает прямой тайм-аут, сбой через прокси и неверный токен, не раскрывает детали ответа", async () => {
  http.mockRejectedValueOnce({cause:{code:"UND_ERR_CONNECT_TIMEOUT"}}).mockRejectedValueOnce({name:"TimeoutError"})
    .mockResolvedValueOnce(Response.json({ok:false,description:"private-error"},{status:401}));
  expect((await checkTelegram("123:fixture")).message).toMatch(/443/);
  expect((await checkTelegram("123:fixture","http://proxy.invalid")).message).toMatch(/через прокси/);
  const result = await checkTelegram("123:fixture");
  expect(result.message).toMatch(/не принял токен/);
  expect(result.message).not.toContain("private");
});
