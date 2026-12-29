// A local integration test, using no BotFather credentials or outgoing HTTP.
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const require=createRequire(import.meta.url);
const {PGlite}=require("@electric-sql/pglite");
const {pg_trgm}=require("@electric-sql/pglite/contrib/pg_trgm");
const {drizzle}=require("drizzle-orm/pglite");
const {build}=require("esbuild");
const pg=new PGlite({extensions:{pg_trgm}});
const origin="http://127.0.0.1:3181";
const url=origin+"/api/director/telegram";
process.env.RURIK_SURFACE="director";
process.env.APP_URL=origin;
process.env.APP_ENCRYPTION_KEY=randomBytes(32).toString("base64");
global.__db=drizzle(pg,{casing:"snake_case"});
global.__admin={id:"chief",role:"admin"};
const botId="123456789";
const token=botId+":"+randomBytes(28).toString("base64url");
let calls=0;
global.__api=async address=>{
  calls++;
  const command=new URL(address).pathname.split("/").at(-1);
  if(command==="getMe")return Response.json({ok:true,result:{is_bot:true,id:+botId,username:"DirectorTestBot"}});
  if(command==="getWebhookInfo")return Response.json({ok:true,result:{url:""}});
  throw Error("Unexpected call");
};
try{
  for (const name of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())
    await pg.exec(readFileSync("drizzle/"+name,"utf8"));
  await pg.exec('insert into "user"(id,name,email,role) values (\'chief\',\'Денис\',\'chief@test.invalid\',\'admin\'), (\'second\',\'Анна\',\'second@test.invalid\',\'admin\')');
  await build({
    stdin:{
      contents:'export {GET,POST} from "./src/app/api/director/telegram/route"; export {connect,linkBot,authorize} from "./src/server/director-telegram/session"; export {setSetting} from "./src/lib/settings/store";',
      resolveDir:process.cwd(),loader:"ts",
    },
    bundle:true,platform:"node",format:"cjs",packages:"external",outfile:".preview/telegram-settings.cjs",
    plugins:[{name:"offline",setup(builder){
      const modules={
        "@/db":"export const db=global.__db",
        "@/server/api-auth":"export const apiUser=async()=>global.__admin",
        "@/lib/integrations/http":"export const httpFetch=global.__api; export const networkErrorMessage=()=>'No network in tests'",
      };
      builder.onResolve({filter:/.*/},args=>Object.hasOwn(modules,args.path)?{path:args.path,namespace:"offline"}:undefined);
      builder.onLoad({filter:/.*/,namespace:"offline"},args=>({contents:modules[args.path]}));
    }}],
  });
  const {GET,POST,connect,linkBot,authorize,setSetting}=require("../../.preview/telegram-settings.cjs");
  const change=async(body,status=200)=>{
    const text=JSON.stringify(body);
    const response=await POST(new Request(url,{method:"POST",headers:{origin,"content-type":"application/json","content-length":String(Buffer.byteLength(text))},body:text}));
    assert.equal(response.status,status);
    const data=await response.json();
    assert.ok(!JSON.stringify(data).includes(token));
    return data;
  };
  const read=async()=> (await GET(new Request(url))).json();
  const row=async()=> (await pg.query("select value, secret from app_setting where key='directorBot'")).rows[0];
  assert.equal((await read()).bot.state,"off");
  const first=await change({op:"connect",token,revision:null});
  assert.equal(first.bot.state,"pending");
  assert.ok(first.code);
  assert.ok(!(await read()).code);
  assert.ok((await row()).secret.startsWith("v1:"));
  for(const s of [token,first.code])assert.ok(!JSON.stringify(await row()).includes(s));
  const revision=first.bot.revision;
  global.__admin.id="second";
  assert.deepEqual((await read()).bot,{state:"other",revision:null});
  await change({op:"disconnect",revision},403);
  global.__admin.id="chief";
  const old=await connect();
  const fresh=await change({op:"renew",revision});
  await change({op:"disconnect",revision},409);
  assert.equal(await linkBot(old,first.code,"8888"),false);
  const current=await connect();
  assert.equal(await linkBot(current,first.code,"8888"),false);
  assert.equal(await linkBot(current,fresh.code,"8888"),true);
  assert.equal(await linkBot(current,fresh.code,"7777"),false);
  assert.equal((await read()).bot.state,"linked");
  assert.ok(await authorize(current,"8888"));
  assert.equal(await authorize(current,"7777"),null);
  // A second account joins without interrupting the first, and leaves without affecting it.
  const invite=await change({op:"renew",revision:fresh.bot.revision});
  assert.equal(invite.bot.revision,fresh.bot.revision);
  assert.equal(invite.bot.state,"linked");
  assert.ok(await authorize(current,"8888"));
  assert.equal(await linkBot(current,fresh.code,"7777"),false);
  assert.equal(await linkBot(current,invite.code,"7777","Анна · @anna"),true);
  assert.equal(await linkBot(current,invite.code,"6666"),false);
  const both=(await read()).bot;
  assert.deepEqual(both.accounts.map(a=>[a.name,a.suffix]),[[undefined,"8888"],["Анна · @anna","7777"]]);
  assert.deepEqual((await row()).value.accounts.map(a=>a.telegramId),["8888","7777"]);
  const [firstAccount,secondAccount]=both.accounts;
  global.__admin.id="second";
  await change({op:"unlink",revision:both.revision,account:secondAccount.key},403);
  global.__admin.id="chief";
  await change({op:"unlink",revision:both.revision,account:secondAccount.key});
  assert.equal(await authorize(current,"7777"),null);
  assert.equal((await authorize(current,"8888")).key,firstAccount.key);
  await change({op:"unlink",revision:both.revision,account:secondAccount.key},409);
  await pg.exec('update "user" set role=\'manager\' where id=\'chief\'');
  assert.equal(await authorize(current,"8888"),null);
  await change({op:"disconnect",revision:fresh.bot.revision},403);
  await pg.exec('update "user" set role=\'admin\' where id=\'chief\'');
  for(const key of ["clientBot","telegram"])
    await assert.rejects(setSetting(key,{}, {token:token+"x"},"chief"),/другом подключении/);
  const before=calls;
  const disabled=await change({op:"disconnect",revision:fresh.bot.revision});
  assert.equal(disabled.bot.state,"off");
  assert.equal(calls,before);
  assert.equal((await row()).secret,null);
  assert.equal(await authorize(current,"8888"),null);
  await setSetting("telegram",{}, {token},"chief");
  await change({op:"connect",token,revision:disabled.bot.revision},409);
  assert.equal((await read()).bot.state,"off");
  console.log("PASS Telegram settings, encrypted pairing, owner checks, revision, revocation and duplicate bot protection");
  if (process.argv.includes("--browser")) {
    await setSetting("telegram",{}, {token:""},"chief");
    const output=await build({
      stdin:{
        contents:`
          import {createRoot} from "react-dom/client";
          import {TelegramSettings} from "./src/app/m/director/telegram-settings";
          createRoot(document.querySelector("main")).render(<section className="dh">
            <dialog open className="dh-popup" aria-labelledby="tg-heading">
            <h1 id="tg-heading">ИИ, голос и Telegram</h1><TelegramSettings/></dialog></section>);`,
        loader:"tsx", resolveDir:process.cwd(),
      }, define:{"process.env.NODE_ENV":'"production"'},bundle:true,jsx:"automatic",
      platform:"browser",mainFields:["browser","main","module"],outfile:".preview/telegram-ui.js",write:false,
    });
    const globals=readFileSync("src/app/globals.css","utf8");
    const css=globals.slice(globals.indexOf(":root {"),globals.indexOf("/* Accent palettes"))+
      readFileSync("src/app/m/leader.css","utf8")+readFileSync("src/app/m/director/director.css","utf8")+
      output.outputFiles.find(f=>f.path.endsWith(".css")).text;
    const html=`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8"><title>Рюрик</title><style>*{box-sizing:border-box}body{margin:0;--font-sans:Arial}button{border:none;background:none}${css}</style></head>
      <body><main class="dm-app"></main><script src="/ui.js"></script></body></html>`;
    console.log("Bundled Telegram settings. Starting Chrome");
    const browser=await require("@playwright/test").chromium.launch({channel:"chrome",headless:true,timeout:120000});
    try {
      const page=await browser.newPage({locale:"ru-RU",timezoneId:"Europe/Moscow",viewport:{width:360,height:800}});
      page.setDefaultTimeout(45000);
      await page.route("**/*",async route=>{
        const request=route.request();
        if(request.url()===url){
          // Interception happens before Chrome adds network-level headers. Recreate
          // what the local Next server receives. Cross-origin rejection has its own test.
          const post=request.postData() ?? "";
          const response=request.method()==="POST" ?
            await POST(new Request(url,{method:"POST",headers:{origin,"content-type":"application/json"},body:post})):
            await GET(new Request(url));
          if(!response.ok)console.error("Telegram settings test",request.method(),response.status);
          return route.fulfill({status:response.status,body:await response.text(),contentType:"application/json"});
        }
        if(request.url()===origin+"/ui.js")
          return route.fulfill({body:output.outputFiles.find(f=>f.path.endsWith(".js")).text,contentType:"application/javascript"});
        if(request.url()===origin+"/m")return route.fulfill({body:html,contentType:"text/html; charset=utf-8"});
        return route.abort();
      });
      await page.goto(origin+"/m");
      console.log("Local settings page opened");
      const button=name=>page.getByRole("button",{name,exact:true});
      await button("Подключить Telegram").click();
      const field=page.getByLabel("Токен бота из @BotFather");
      await field.waitFor();
      assert.equal(await field.getAttribute("type"),"password");
      await page.addScriptTag({content:readFileSync(require.resolve("axe-core/axe.min.js"),"utf8")});
      const layout=async()=>{
        assert.ok(await page.locator("dialog").evaluate(node=>node.scrollWidth<=node.clientWidth && node.getBoundingClientRect().right<=innerWidth));
        assert.deepEqual(await page.evaluate(async()=>(await axe.run()).violations.filter(v=>["serious","critical"].includes(v.impact)).map(v=>[v.id,v.nodes[0].target])),[]);
      };
      await layout();
      console.log("Mobile form checked");
      await field.fill(token);
      await button("Проверить и подключить").click();
      const share=page.getByRole("link",{name:"Открыть в Telegram"});
      await share.waitFor();
      const deepLink=new URL(await share.getAttribute("href"));
      assert.equal(deepLink.origin,"https://t.me");
      assert.ok(!((await page.content()).includes(token)));
      await layout();
      console.log("Mobile link checked");
      assert.ok(await linkBot(await connect(),deepLink.searchParams.get("start"),"12345"));
      // Check the open form's refresh on returning from Telegram.
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText("ID ••••2345").waitFor();
      await layout();
      await button("Добавить аккаунт").click();
      await share.waitFor();
      const next=new URL(await share.getAttribute("href")).searchParams.get("start");
      assert.notEqual(next,deepLink.searchParams.get("start"));
      await layout();
      assert.ok(await linkBot(await connect(),next,"67890","Анна Константиновна Преображенская · @anna_preobrazhenskaya"));
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText(/ID ••••7890/).waitFor();
      assert.equal(await share.count(),0);
      await layout();
      await page.screenshot({path:".preview/telegram-accounts.png"});
      await pg.query("update app_setting set value=value||$1::jsonb where key='directorBot'",[JSON.stringify({groups:[{key:crypto.randomUUID(),groupId:"-1001",title:"Стройка на Лесной, общий чат подрядчиков",state:"new"}]})]);
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText("Сообщения не сохраняются.").waitFor();
      await layout();
      await page.getByRole("button",{name:/^Читать группу Стройка/}).click();
      await page.getByText(/Задачи создаются без подтверждения/).waitFor();
      assert.equal((await row()).value.groups[0].state,"on");
      assert.ok(Date.parse((await row()).value.groups[0].since)<=Date.now());
      assert.ok(!JSON.stringify((await read()).bot).includes("-1001"));
      await layout();
      const groupKey=(await row()).value.groups[0].key;
      await pg.query("insert into director_group_member(created_by,group_key,telegram_id,name,username,role) values ('chief',$1,'5000000001','Константин Константинопольский','konstantin_konstantinopolsky','owner')",[groupKey]);
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
      await page.getByText(/^Участники: 1/).click();
      await page.getByText("5000000001").waitFor();
      await layout();
      await page.screenshot({path:".preview/telegram-group.png"});
      console.log("Group allowed");
      await page.getByRole("button",{name:/Отключить аккаунт Анна/}).click();
      await layout();
      await button("Да, отключить аккаунт").click();
      await page.getByText(/ID ••••7890/).waitFor({state:"detached"});
      await page.getByText("ID ••••2345").waitFor();
      console.log("Second account added and removed");
      await page.setViewportSize({width:1280,height:950});
      await layout();
      console.log("Desktop linked state checked");
      await button("Проверить токен").click();
      await page.getByText("Telegram подтвердил токен.").waitFor();
      await button("Отключить бота").click();
      await button("Да, отключить").click();
      await button("Подключить Telegram").waitFor();
      assert.equal((await row()).secret,null);
      console.log("PASS Telegram setup in Chrome, 360 and 1280px, axe serious/critical, private link and disconnect");
    } finally {await browser.close();}
  }
}finally{
  await pg.close();
}
