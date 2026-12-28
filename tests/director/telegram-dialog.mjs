// Real migrations + director business logic. Telegram transport stays fully in memory.
import { createRequire } from "node:module";
import { readFileSync,readdirSync,mkdirSync,mkdtempSync,rmSync } from "node:fs";
import {resolve,dirname} from "node:path";
import { randomBytes,randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { build } from "esbuild";

const require=createRequire(import.meta.url);
const {PGlite}=require("@electric-sql/pglite");
const {pg_trgm}=require("@electric-sql/pglite/contrib/pg_trgm");
const {drizzle}=require("drizzle-orm/pglite");
process.env.RURIK_SURFACE="director";
process.env.RURIK_LOCAL_LLM="0";
process.env.RURIK_INLINE_EXTRACT="1";
const root=resolve(".preview");
mkdirSync(root,{recursive:true});
const storage=mkdtempSync(resolve(root,"telegram-test-"));
process.env.FILES_DIR=storage;
process.env.APP_ENCRYPTION_KEY=randomBytes(32).toString("base64");
const pg=await PGlite.create("memory://",{extensions:{pg_trgm}});
try{
  for(const name of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort())
    await pg.exec(readFileSync("drizzle/"+name,"utf8"));
  globalThis.testBotDb=drizzle(pg,{casing:"snake_case"});
  await build({
    stdin:{contents:[
      'export {pollOnce} from "./src/server/director-telegram/index";',
      'export {connect,readCursor} from "./src/server/director-telegram/session";',
      'export {setSetting} from "./src/lib/settings/store";',
      'export {handle} from "./src/server/director/service";',
      'export {submitTask} from "./src/server/task-flow";',
    ].join("\n"),resolveDir:process.cwd(),loader:"ts"},
    bundle:true,platform:"node",format:"cjs",packages:"external",outfile:".preview/telegram-dialog.cjs",
    plugins:[{name:"isolated-runtime",setup(b){
      b.onResolve({filter:/^(@\/db|server-only|@\/lib\/queue|@\/lib\/redis)$/},a=>({path:a.path,namespace:"test"}));
      b.onResolve({filter:/^@\/server\/telegram\/transcribe$/},a=>({path:a.path,namespace:"test"}));
      b.onLoad({filter:/.*/,namespace:"test"},a=>({contents:({
        "@/db":"export const db=globalThis.testBotDb",
        "server-only":"",
        "@/lib/queue":"export const enqueue=async()=>{}; export const redisConnection=()=>({});",
        "@/lib/redis":"export const redis=()=>new Map();",
        "@/server/telegram/transcribe":"export const whisperStatus=()=>({model:true,binary:true,ffmpeg:true});export const transcribe=async()=> 'Поставь мне проверить звонок';",
      })[a.path]}));
    }}]
  });
  const {pollOnce,connect,readCursor,setSetting,handle,submitTask}=require("../../.preview/telegram-dialog.cjs");
  const actor={id:"me",name:"Денис"};
  await pg.exec('insert into "user"(id,name,email,role) values (\'me\',\'Денис\',\'d@test.invalid\',\'admin\'), (\'iv\',\'Иван Петров\',\'i@test.invalid\',\'manager\')');
  const botId=12345678, token=botId+":"+randomBytes(32).toString("hex"), code=randomBytes(24).toString("hex");
  await setSetting("directorBot",{enabled:true,ownerId:"me",botId:String(botId),revision:randomUUID(),
    pairingExpiresAt:new Date(Date.now()+600000).toISOString()},{token,pairingCode:code},"me");
  await handle(actor,{cmd:{op:"auto",enabled:true},requestId:randomUUID()});
  let counter=0;
  const messages=[];
  let recipient="1024";
  const from={id:1024,is_bot:false};
  const chat={type:"private",id:1024};
  const controller=new AbortController();
  const api={
    ack:async()=>{},
    download:async()=>Buffer.from("Поставка в четверг"),
    send:async(id,r)=>{assert.equal(id,recipient);messages.push(r);},
  };
  const emit=async(value,conf,repeat=false)=>{
    const update_id=repeat?counter:++counter;
    const c=conf||await connect();
    assert.ok(c);
    // Even if Telegram redelivers an older update, the persisted offset must suppress it.
    api.updates=async()=>[{update_id,...value}];
    const before=messages.length;
    await pollOnce(c,api,controller.signal);
    return messages.length===before?null:messages.at(-1);
  };
  const date=()=>Math.floor(Date.now()/1000);
  const say=(text,patch={})=>emit({message:{chat,from,date:date(),text,...patch}});
  const callback=data=>({callback_query:{data,id:"mock",from,message:{date:date(),chat,from:{id:botId,is_bot:true}}}});
  const press=data=>emit(callback(data));
  const get=(r,match)=>r.keys.flat().find(k=>match.test(k.callback_data))?.callback_data;
  const count=async()=>Number((await pg.query("select count(*) as n from task")).rows[0].n);
  assert.equal(await say("/start "+code,{chat:{...chat,type:"group"}}),null);
  assert.equal(await say("/start "+code,{forward_origin:{}}),null);
  assert.equal(await say("/start "+"a".repeat(48)),null);
  assert.ok((await say("/start "+code)).text.includes("кабинет"));
  assert.equal(await say("/start "+code),null);
  assert.equal(await say("/tasks",{from:{...from,id:8192},chat:{...chat,id:8192}}),null);
  assert.match((await say("/create Стройка")).text,/Стройка/);
  const project=get(await say("/projects"),/^project:/);
  assert.ok(project);
  const v=await say("Поставь мне проверить сметы");
  const confirm=get(v,/^yes:/);
  assert.ok(confirm);
  assert.equal(await count(),0);
  await press(confirm);
  assert.equal(await count(),1);
  assert.equal(await emit(callback(confirm),null,true),null);
  assert.match((await press(confirm)).text,/изменился/);
  assert.equal(await count(),1);
  const own=get(await say("/tasks"),/^task:/);
  const done=get(await press(own),/^done:/);
  assert.ok(done);
  assert.match((await press(done)).text,/выполнена/);
  assert.match((await press(done)).text,/изменились/);
  const delegated=await say("Пусть Иван Петров пришлёт макет к пятнице.");
  assert.match(delegated.text,/Иван Петров/);
  assert.equal(await count(),1);
  await press(get(delegated,/^yes:/));
  assert.equal(await count(),2);
  assert.match((await say("/delegated")).text,/макет/i);
  const staff={id:"iv",name:"Иван Петров"};
  const id=(await pg.query("select id from task where assignee_id='iv'")).rows[0].id;
  assert.ok((await submitTask(id,staff,"Первый вариант готов")).ok);
  const work=await press(get(await say("/review"),/^task:/));
  assert.match(work.text,/Первый вариант готов/);
  await press(get(work,/^return:/));
  assert.match((await say("/return Изменить поля")).text,/Возвращено/);
  assert.ok((await submitTask(id,staff,"Исправленный вариант готов")).ok);
  assert.match((await press(get(work,/^accept:/))).text,/изменились/);
  const fixed=await press(get(await say("/review"),/^task:/));
  assert.match((await press(get(fixed,/^accept:/))).text,/Принято/);
  const memory=await say("Решили запускать сначала одну зону");
  await press(get(memory,/^yes:/));
  assert.match((await say("/memory")).text,/одну зону/);
  assert.match((await say("/general")).text,/Общие/);
  assert.doesNotMatch((await say("/memory")).text,/одну зону/);
  await press(project);
  assert.match((await say("/memory")).text,/одну зону/);
  const file=await say(undefined,{document:{file_id:"abc",file_name:"Поставка.txt",file_size:32}});
  assert.match(file.text,/Поставка.txt/);
  await press(get(await say("/materials"),/^doc:/));
  assert.match((await say("Когда поставка?")).text,/четверг/i);
  await say("/unselect");
  globalThis.rurikVoiceWindows=async()=>new Uint8Array(100);
  const heard=await say(undefined,{voice:{file_id:"mock",duration:4,file_size:100}});
  assert.match(heard.text,/Распознал/);
  assert.equal(heard.wav.length,100);
  assert.equal(await count(),2);
  await press(get(heard,/^no:/));
  assert.equal(await count(),2);
  assert.match((await say(undefined,{voice:{file_id:"mock",duration:184,file_size:100}})).text,/до 3 минут/);
  const c=await connect();
  const spot=async i=>{const v=await readCursor(c);return v.positions?.[(await accounts())[i].key];};
  const accounts=async()=>(await pg.query("select value from app_setting where key='directorBot'")).rows[0].value.accounts;
  const firstChat=(await spot(0)).chatId;
  assert.ok(firstChat);
  // A second account: same cabinet, its own chat. The first one keeps its place.
  const secondCode=randomBytes(24).toString("hex");
  await setSetting("directorBot",{pairingExpiresAt:new Date(Date.now()+600000).toISOString()},{pairingCode:secondCode},"me");
  const second={from:{id:2048,is_bot:false,first_name:"Анна",username:"anna"},chat:{...chat,id:2048}};
  assert.equal(await say("/tasks",second),null);
  recipient="2048";
  assert.match((await say("/start "+secondCode,second)).text,/кабинет/);
  assert.equal((await accounts())[1].name,"Анна · @anna");
  const secondChat=(await spot(1)).chatId;
  assert.notEqual(secondChat,firstChat);
  assert.match((await say("/history",second)).text,/Пока нет записей/);
  assert.match((await say("Поставь мне заказать кабель",second)).text,/кабель/);
  recipient="1024";
  assert.doesNotMatch((await say("/draft")).text,/кабель/);
  assert.equal((await spot(0)).chatId,firstChat);
  assert.equal((await spot(1)).chatId,secondChat);
  // Unlinking one account stops it at once and leaves the other working.
  const [kept]=await accounts();
  await setSetting("directorBot",{accounts:[kept]},{},"me");
  assert.equal(await say("/tasks",second),null);
  assert.ok((await say("/tasks")).text);
  assert.deepEqual(Object.keys((await readCursor(c)).positions),[kept.key]);
  // An installation linked before this version continues in the same chat without a new link.
  await setSetting("directorBot",{accounts:undefined,telegramId:"1024",linkedAt:kept.linkedAt},{},"me");
  await pg.query("update app_setting set value=(value-'positions')||jsonb_build_object('chatId',$1::text) where key='directorBotRuntime'",[firstChat]);
  assert.ok((await say("/menu")).text);
  assert.equal((await readCursor(c)).positions.first.chatId,firstChat);
  await pg.exec('update "user" set role=\'manager\' where id=\'me\'');
  assert.equal(await connect(),null);
  assert.equal(await emit({message:{chat,from,text:"/tasks",date:date()}},c),null);
  assert.ok(!JSON.stringify(messages).includes(code));
  assert.ok(!JSON.stringify(messages).includes(token));
  console.log("PASS Telegram private binding, role revocation, project, confirmation, duplicate delivery, task lifecycle, return, acceptance, memory, TXT, simulated voice");
}finally{
  await pg.close();
  if(dirname(storage)===root && storage.startsWith(resolve(root,"telegram-test-")))rmSync(storage,{recursive:true,force:true});
}
