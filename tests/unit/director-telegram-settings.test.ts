import { afterEach, expect, it, vi } from "vitest";
import { authorizeCommand, botCommand, botState, inspectBot, pairing } from "@/server/director-telegram/config";
import { GET, POST } from "@/app/api/director/telegram/route";
import { portalPath } from "@/lib/portal.mjs";

const { network, actor } = vi.hoisted(()=>({network:vi.fn(),actor:vi.fn()}));
vi.mock("@/lib/integrations/http",()=>({httpFetch:network,networkErrorMessage:()=>"Нет связи с Telegram."}));
vi.mock("@/server/api-auth",()=>({apiUser:actor}));
vi.mock("@/db",()=>({db:{}}));
const fake = "123456789:"+"X".repeat(34);
const owner="owner";
const bot={botId:"123456789",botUsername:"MyDirectorBot"};
const identity = ()=>Response.json({ok:true,result:{is_bot:true,id:123456789,username:bot.botUsername}});
const now=Date.parse("2026-12-27T09:00:00Z");
afterEach(()=>{
  network.mockReset();
  actor.mockReset();
  vi.unstubAllEnvs();
});

it("проверяет идентичность бота и webhook без изменения внешних настроек",async()=>{
  network.mockResolvedValueOnce(identity()).mockResolvedValueOnce(Response.json({ok:true,result:{url:""}}));
  expect(await inspectBot(fake)).toEqual(bot);
  expect(network.mock.calls.map(([url])=>url.split("/").at(-1))).toEqual(["getMe","getWebhookInfo"]);
  for(const [url,opts] of network.mock.calls){
    expect(new URL(url).origin).toBe("https://api.telegram.org");
    expect(opts.redirect).toBe("error");
  }
});
it("при существующем webhook сохраняет прежнюю конфигурацию",async()=>{
  network.mockResolvedValueOnce(identity()).mockResolvedValueOnce(Response.json({ok:true,result:{url:"https://other.invalid/private"}}));
  await expect(inspectBot(fake)).rejects.toThrow("webhook");
  expect(network).toHaveBeenCalledTimes(2);
});
it("не включает секреты из сетевой ошибки или ответа Telegram в текст ошибки",async()=>{
  network.mockRejectedValueOnce(Error(fake)).mockResolvedValueOnce(Response.json({ok:false,description:fake},{status:401}));
  await expect(inspectBot(fake)).rejects.toThrow("Нет связи");
  await expect(inspectBot(fake)).rejects.toThrow("отклонил токен");
  expect(botCommand.safeParse({op:"connect",token:"https://example.invalid",revision:null}).success).toBe(false);
  expect(botCommand.safeParse({op:"connect",token:fake,revision:null,telegramId:"1"}).success).toBe(false);
});
it("одноразовая ссылка действует 10 минут, аккаунт и токен скрыты",()=>{
  const {code,value}=pairing(owner,bot,now);
  expect(code).toMatch(/^[a-f0-9]{48}$/);
  expect(pairing(owner,bot,now).code).not.toEqual(code);
  expect(botState(owner,value,undefined,now+599999).state).toBe("pending");
  expect(botState(owner,value,undefined,now+600000).state).toBe("expired");
  expect(botState("someone",value)).toEqual({state:"other",revision:null});
  const current={...value,pairingExpiresAt:undefined,telegramId:"987654321"};
  const dto=botState(owner,current,{revision:value.revision,at:new Date(now).toISOString(),error:fake},now);
  expect(dto).toMatchObject({state:"linked",accounts:[{key:"first",suffix:"4321"}],online:false});
  for(const secret of [fake,code,"987654321",owner])expect(JSON.stringify(dto)).not.toContain(secret);
});
it("не принимает операции из чужого кабинета, устаревшие правки, лишние аккаунты и отключение неизвестного",()=>{
  const {value}=pairing(owner,bot,now);
  const command={op:"renew" as const, revision:value.revision};
  expect(()=>authorizeCommand("other",value,command)).toThrow("другому");
  expect(()=>authorizeCommand(owner,value,{...command,revision:null})).toThrow("изменились");
  const accounts=Array.from({length:10},(_,i)=>({key:"k"+i,telegramId:String(100+i),linkedAt:""}));
  expect(()=>authorizeCommand(owner,{...value,accounts:accounts.slice(1)},command)).not.toThrow();
  expect(()=>authorizeCommand(owner,{...value,accounts},command)).toThrow("Подключено 10");
  const unlink={op:"unlink" as const,revision:value.revision,account:"k3"};
  expect(()=>authorizeCommand(owner,{...value,accounts},unlink)).not.toThrow();
  expect(()=>authorizeCommand(owner,value,unlink)).toThrow("уже отключён");
  expect(()=>authorizeCommand(owner,value,command)).not.toThrow();
});
it("доверяет только актуальному состоянию процесса бота",()=>{
  const {value}=pairing(owner,bot,now);
  const beat={revision:value.revision,at:new Date(now).toISOString()};
  expect(botState(owner,value,beat,now)).toMatchObject({online:true});
  expect(botState(owner,value,beat,now+90001)).toMatchObject({online:false});
  expect(botState(owner,value,{...beat,revision:"old"},now)).toMatchObject({online:false});
});
it("настройка доступна только через кабинет руководителя, для администратора с того же сайта",async()=>{
  const path="/api/director/telegram";
  const origin="http://127.0.0.1:3181";
  vi.stubEnv("APP_URL",origin);
  vi.stubEnv("RURIK_SURFACE","crm");
  expect(portalPath(path)).toBe(false);
  expect((await GET(new Request(origin+path))).status).toBe(404);
  vi.stubEnv("RURIK_SURFACE","director");
  expect(portalPath(path)).toBe(true);
  actor.mockResolvedValue({role:"manager",id:"m"});
  const blocked=await GET(new Request(origin+path));
  expect(blocked.status).toBe(403);
  expect(blocked.headers.get("cache-control")).toContain("no-store");
  actor.mockResolvedValue({role:"admin",id:owner});
  expect((await POST(new Request(origin+path,{method:"POST",headers:{origin:"http://127.0.0.1:3180"}}))).status).toBe(403);
  expect(network).not.toHaveBeenCalled();
});
it("читает JSON без Content-Length и ограничивает фактический размер тела в байтах",async()=>{
  const origin="http://127.0.0.1:3181";
  vi.stubEnv("APP_URL",origin);
  vi.stubEnv("RURIK_SURFACE","director");
  actor.mockResolvedValue({role:"admin",id:owner});
  const send=(body:string,header?:string)=>POST(new Request(origin+"/api/director/telegram",{
    method:"POST",body,headers:{origin,"content-type":"application/json",...(header?{"content-length":header}:{})},
  }));
  expect((await send("{}")).status).toBe(400);
  expect((await send("Я".repeat(1024))).status).toBe(400);
  expect((await send("Я".repeat(1025))).status).toBe(413);
  expect((await send("A".repeat(2049),"1")).status).toBe(413);
  expect((await send("{}","9999")).status).toBe(413);
  expect(network).not.toHaveBeenCalled();
});
