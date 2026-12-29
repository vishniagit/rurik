// Group messages: permission, storage and sorting. Telegram and the model are stand-ins.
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
const storage=mkdtempSync(resolve(root,"telegram-groups-"));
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
      'export {connect} from "./src/server/director-telegram/session";',
      'export {readBotState} from "./src/server/director-telegram/config";',
      'export {setSetting} from "./src/lib/settings/store";',
      'export {handle} from "./src/server/director/service";',
      'export {sortGroups,refreshPeople} from "./src/server/director-telegram/groups";',
    ].join("\n"),resolveDir:process.cwd(),loader:"ts"},
    bundle:true,platform:"node",format:"cjs",packages:"external",outfile:".preview/telegram-groups.cjs",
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
  const {pollOnce,connect,setSetting,handle,sortGroups,refreshPeople,readBotState}=require("../../.preview/telegram-groups.cjs");
  const actor={id:"me",name:"Денис"};
  await pg.exec('insert into "user"(id,name,email,role) values (\'me\',\'Денис\',\'d@test.invalid\',\'admin\'), (\'iv\',\'Иван Петров\',\'i@test.invalid\',\'manager\')');
  const botId=12345678, token=botId+":"+randomBytes(32).toString("hex");
  await setSetting("directorBot",{enabled:true,ownerId:"me",botId:String(botId),revision:randomUUID(),
    accounts:[{key:"a",telegramId:"1024",linkedAt:new Date(Date.now()-1000).toISOString()}]},{token},"me");
  await handle(actor,{cmd:{op:"project",value:{name:"Стройка",aliases:[],goal:"",archived:false,members:{},clientId:null,dealId:null}},requestId:randomUUID()});
  const signal=new AbortController().signal;
  const sent=[];
  let update=0,number=0;
  const api={ack:async()=>{},send:async(id,r)=>{sent.push(r);},download:async()=>Buffer.from("Смета 100 тысяч")};
  const emit=async(value,id=++update)=>{api.updates=async()=>[{update_id:id,...value}];await pollOnce(await connect(),api,signal);};
  const chat={id:-500,type:"group",title:"Объект"};
  const anna={id:77,is_bot:false,first_name:"Анна"};
  const now=()=>Math.floor(Date.now()/1000);
  const post=(text,patch={},kind="message")=>emit({[kind]:{chat,from:anna,date:now(),message_id:++number,text,...patch}});
  const groups=async()=>(await pg.query("select value from app_setting where key='directorBot'")).rows[0].value.groups;
  const allow=async(patch)=>setSetting("directorBot",{groups:(await groups()).map(g=>({...g,...patch}))},{},"me");
  const stored=async()=>(await pg.query("select * from director_group_message order by message_id")).rows;
  const tasks=async()=>(await pg.query("select title,assignee_id,due_at from task order by created_at,title")).rows;
  const later=()=>Date.now()+120000;
  let calls=[];
  const model=answer=>async(prompt,payload)=>{calls.push(JSON.parse(payload));return answer(calls.at(-1));};
  const sort=async(answer,when=later())=>sortGroups(await connect(),api,signal,when,model(answer));

  // An unknown group is listed, its messages are not kept.
  await emit({my_chat_member:{chat,new_chat_member:{status:"member"}}});
  assert.deepEqual((await groups()).map(g=>[g.title,g.state,g.admin]),[["Объект","new",false]]);
  await post("Секрет до разрешения");
  assert.equal((await stored()).length,0);
  assert.equal((await groups()).length,1);
  await allow({state:"on",since:new Date(Date.now()-5000).toISOString()});
  await post("Старое",{date:now()-3600});
  assert.equal((await stored()).length,0);

  // Members cannot command Rurik, not even a linked account.
  const projects=async()=>Number((await pg.query("select count(*) n from director_project")).rows[0].n);
  await post("/create Чужой проект",{from:{...anna,id:1024}});
  await post("Создай проект Взлом",{from:{...anna,id:1024}});
  await post("Иван, пришли смету по стройке к пятнице");
  await post("Кто-нибудь, закажите бетон");
  await post("Пусть Олег проверит ворота");
  assert.equal(sent.length,0);
  await emit({message:{chat,from:anna,date:now(),message_id:number,text:"повтор"}});
  await emit({edited_message:{chat,from:anna,date:now(),edit_date:now(),message_id:number,text:"Пусть Олег проверит ворота и замки"}});
  assert.deepEqual((await stored()).map(m=>m.text),["Создай проект Взлом","Иван, пришли смету по стройке к пятнице",
    "Кто-нибудь, закажите бетон","Пусть Олег проверит ворота и замки"]);
  await post(undefined,{document:{file_id:"f",file_name:"Смета.txt",file_size:20},caption:"смета"});
  await post(undefined,{voice:{file_id:"v",duration:3,file_size:20}});

  // A pause is needed before sorting. A failing model loses nothing.
  await sort(()=>{throw Error("not yet");},Date.now());
  assert.equal(calls.length,0);
  await sort(()=>{throw Error("down");});
  assert.equal(calls.length,1);
  assert.equal((await tasks()).length,0);
  assert.ok((await stored()).every(m=>!m.sorted_at));
  const due=new Date(Date.now()+3*86400000).toISOString().slice(0,10);
  const item=(n,title,patch={})=>({n,kind:"task",title,project:null,assignee:null,date:null,time:null,...patch});
  await sort(p=>({messages:p.messages.map(m=>({n:m.n,project:[2,5].includes(m.n)?"Стройка":"Нет такого"})),items:[
    item(2,"Прислать смету",{project:"Стройка",assignee:"Иван Петров",date:due}),
    item(3,"Заказать бетон"),
    item(4,"Проверить ворота и замки",{assignee:"Олег",date:"2020-01-01"}),
    item(4,"Решили начать с ворот",{kind:"decision"}),
    item(99,"Выдумка"),
  ]}),later()+600000);
  assert.match(calls.at(-1).messages[5].text,/голосовое.*звонок/);
  assert.match(calls.at(-1).messages[4].text,/файл Смета.txt/);
  const made=await tasks();
  assert.equal(made.length,3);
  const by=t=>made.find(x=>x.title.startsWith(t));
  assert.equal(by("Прислать смету").assignee_id,"iv");
  assert.equal(by("Заказать бетон").assignee_id,"me");
  assert.equal(by("Проверить ворота").title,"Проверить ворота и замки (исполнитель: Олег)");
  assert.equal(by("Проверить ворота").due_at,null);
  assert.equal(await projects(),1);
  const rows=await stored();
  assert.ok(rows.every(m=>m.sorted_at && m.turn_id));
  assert.equal(rows.filter(m=>m.project_id).length,2);
  assert.deepEqual(rows.map(m=>m.items.length),[0,1,1,2,0,0]);
  const file=(await pg.query("select project_id,title from director_record where kind='file'")).rows;
  assert.ok(file.length===1 && file[0].project_id);
  const [g]=await groups();
  const view=await handle(actor,{cmd:{op:"open",chatId:g.chatId},requestId:randomUUID()});
  assert.match(view.turns[0].query,/Анна: Иван, пришли смету/);
  assert.match(view.turns[0].answer,/Сохранил сообщений: 6/);
  assert.equal(view.results.length,4);
  assert.equal(sent.length,0);

  // Known work is not duplicated, and nothing is sorted twice.
  const before=calls.length;
  await sort(()=>({messages:[],items:[]}),later()+900000);
  assert.equal(calls.length,before);
  await post("Напоминаю, закажите бетон");
  await sort(()=>({messages:[],items:[item(1,"Заказать бетон")]}),later()+900000);
  assert.equal((await tasks()).length,3);
  assert.ok(calls.at(-1).tasks.includes("Заказать бетон"));
  assert.equal(calls.at(-1).earlier.length,6);

  // The group becomes a supergroup when the bot is made an administrator.
  await emit({message:{chat,from:anna,date:now(),message_id:++number,migrate_to_chat_id:-100777}});
  chat.id=-100777;chat.type="supergroup";number=0;
  await emit({my_chat_member:{chat,new_chat_member:{status:"administrator"}}});
  assert.deepEqual((await groups()).map(x=>[x.groupId,x.state,x.admin,x.chatId]),[["-100777","on",true,g.chatId]]);
  await post("Сообщение в новой группе");
  assert.equal((await stored()).filter(m=>m.group_id==="-100777").length,1);
  // People: administrators and size from Telegram, the rest as they write, join or leave.
  api.groupPeople=async id=>{assert.equal(id,"-100777");return {size:9,list:[
    {status:"creator",user:{id:5000000001,is_bot:false,first_name:"Олег",last_name:"К",username:"oleg"}},
    {status:"administrator",user:{id:botId,is_bot:true,first_name:"bot"}}]};};
  await refreshPeople(await connect(),api);
  await emit({message:{chat,from:anna,date:now(),message_id:++number,new_chat_members:[{id:78,is_bot:false,first_name:"Пётр"}]}});
  await emit({chat_member:{chat,new_chat_member:{status:"left",user:{id:78,is_bot:false,first_name:"Пётр"}}}});
  await emit({message:{chat,from:{id:1087968824,is_bot:true,first_name:"Group"},sender_chat:{id:-100777,title:"Объект"},date:now(),message_id:++number,text:"Анонимно"}});
  const listed=(await readBotState("me")).groups[0];
  assert.equal(listed.size,9);
  assert.deepEqual(listed.people.map(p=>[p.id,p.name,p.role]).sort(),[["1024","Анна","member"],["12345678","bot","admin"],
    ["5000000001","Олег К","owner"],["77","Анна","member"],["78","Пётр","left"]]);
  const authors=(await stored()).filter(m=>m.group_id==="-100777").map(m=>m.author_id);
  assert.deepEqual(authors,["77",null]);
  assert.equal(Number((await pg.query("select count(*) n from app_setting where value::text like '%5000000001%'")).rows[0].n),0);
  // Permission withdrawn while the model works: nothing is created.
  await sortGroups(await connect(),api,signal,later()+1200000,async()=>{await allow({state:"off"});return {messages:[],items:[item(1,"Поздняя задача")]};});
  assert.equal((await tasks()).length,3);
  await post("После отключения");
  assert.equal((await stored()).filter(m=>m.group_id==="-100777").length,2);
  await emit({message:{chat:{id:1024,type:"private"},from:{id:1024,is_bot:false},date:now(),message_id:1,text:"/menu"}});
  assert.equal(sent.length,1);
  console.log("PASS Telegram groups: permission, storage, edits, files, voice, automatic tasks, no commands, retry, supergroup, people and IDs, revocation");
}finally{
  await pg.close();
  if(dirname(storage)===root && storage.startsWith(resolve(root,"telegram-groups-")))rmSync(storage,{recursive:true,force:true});
}
