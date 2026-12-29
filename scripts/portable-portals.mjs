// Isolated single-user Windows stand. A single in-process PGlite owns the data directory.
// Two separate Next.js processes connect over private parent-child IPC, never a listening SQL port.
import {createRequire} from "node:module";
import {execFile,fork} from "node:child_process";
import {Duplex} from "node:stream";
import {randomBytes} from "node:crypto";
import {parseEnv} from "node:util";
import {resolve,join} from "node:path";
import {homedir} from "node:os";
import {fileURLToPath} from "node:url";
import {existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync} from "node:fs";
import {createServer} from "node:net";
import {once} from "node:events";
import postgres from "postgres";
import {hashPassword} from "better-auth/crypto";
import {portableBuild} from "./portable-build.mjs";
const script=fileURLToPath(import.meta.url);
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const require=createRequire(import.meta.url);
const testCRM=process.argv.includes("--verify-crm");
const test=testCRM || process.argv.includes("--verify");
const home=resolve("../.data/portable");
const data=join(home,"instance");
const ip="127.0.0.1";
const passfile=join(data,".env");
const email="director@rurik.test";
const host=p=>"http://"+ip+":"+p;
const random=()=>randomBytes(32).toString("hex");
// Windows provides two local Russian voices even when Chrome exposes no voices.
// The user's sentence is stdin data only. No shell, command interpolation or audio files.
async function localVoice(){
  const shell=join(process.env.SystemRoot ?? "C:\\Windows","System32","WindowsPowerShell","v1.0","powershell.exe");
  const script=resolve("scripts/windows-speech.ps1");
  let busy=false;
  const speak=async text=>{
    if(busy || typeof text!=="string" || !text.trim() || text.length>700)throw Error("Озвучка занята");
    busy=true;
    try {
      return await new Promise((ok,fail)=>{
        const child=execFile(shell,["-NoProfile","-NonInteractive","-File",script],
          {windowsHide:true,encoding:"buffer",timeout:14000,maxBuffer:12000000},(error,wav)=>{
            if(error || wav?.length<100 || wav.toString("ascii",0,4)!=="RIFF" || wav.toString("ascii",8,12)!=="WAVE")
              return fail(Error("Нет русского голоса Windows"));
            ok(wav);
          });
        child.stdin.on("error",()=>fail(Error("Не удалось включить голос")));
        child.stdin.end(Buffer.from(text,"utf8").toString("base64")+"\n");
      });
    } finally {busy=false;}
  };
  await speak("Рюрик на связи.");
  globalThis.rurikVoiceWindows=speak;
}
async function web(){
  if(process.platform==="win32" && process.env.RURIK_SURFACE==="director" && !process.env.RURIK_TTS_PORT){
    await localVoice().catch(()=>console.log("Русская озвучка Windows недоступна. Проверю голос браузера."));
  }
  const socket = new Duplex({
    read(){},
    write(chunk,encoding,cb){process.send({stream:Buffer.from(chunk)},cb)}
  });
  socket.serial=true;
  process.on("message",m=>{if(m.stream)socket.push(m.stream)});
  process.on("disconnect",()=>process.exit(0));
  globalThis.pg=postgres(process.env.DATABASE_URL,{max:1,prepare:false,fetch_types:false,ssl:false,idle_timeout:0,max_lifetime:0,socket:async()=>socket});
  // Only short-lived voice confirmations and presence use this local store.
  const entries=new Map();
  // There is no background worker on the portable installation. Do not let
  // BullMQ retry against an absent Redis indefinitely or claim a job ran.
  globalThis.ryurikQueue=globalThis.ryurikHeavyQueue={
    add:async()=>{throw new Error("Для фоновых заданий запустите Рюрик через Docker.")}
  };
  globalThis.ryurikRedis={
    get:async k=>{const e=entries.get(k);return e?.expires>Date.now()?e.value:null},
    set:async(k,value,mode,ttl)=>{entries.set(k,{value,expires:Date.now()+1000*(mode==="EX"?ttl:180)});return "OK"},
    del:async k=>Number(entries.delete(k)),ping:async()=>"PONG"
  };
  await import("../server.mjs");
}
async function available(port) {
  const s=createServer();
  s.listen(port,ip);
  await once(s,"listening");
  const actual=s.address().port;
  await new Promise(ok=>s.close(ok));
  return actual;
}
async function start(){
  const dist = process.env.NEXT_DIST_DIR ?? portableBuild();
  const python = join(homedir(),".cache","codex-runtimes","codex-primary-runtime","dependencies","python","python.exe");
  if (process.platform === "win32" && !process.env.RURIK_PDF_PYTHON && existsSync(python))
    process.env.RURIK_PDF_PYTHON = python;
  const ports=[await available(test?0:3180),await available(test?0:3181)];
  const {PGlite}=require(join(home,"node_modules/@electric-sql/pglite"));
  const {pg_trgm}=require(join(home,"node_modules/@electric-sql/pglite/dist/contrib/pg_trgm.cjs"));
  let credentials={BETTER_AUTH_SECRET:random(),APP_ENCRYPTION_KEY:randomBytes(32).toString("base64"),LOCAL_PASSWORD:randomBytes(16).toString("base64url")};
  if(!test){
    mkdirSync(data,{recursive:true});
    if(!existsSync(passfile)) writeFileSync(passfile,Object.entries(credentials).map(([k,v])=>k+"="+v).join("\n")+"\n",{flag:"wx",mode:0o600});
    credentials=parseEnv(readFileSync(passfile,"utf8"));
  }
  const db=await PGlite.create(test?"memory://":join(data,"pg"),{extensions:{pg_trgm}});
  await db.exec("create table if not exists local_migrations (file text primary key)");
  for(const name of readdirSync("drizzle").filter(f=>f.endsWith(".sql")).sort()){
    if((await db.query("select 1 from local_migrations where file=$1",[name])).rows.length)continue;
    await db.transaction(async t=>{await t.exec(readFileSync("drizzle/"+name,"utf8"));await t.query("insert into local_migrations values($1)",[name])});
  }
  if(!(await db.query('select 1 from "user" limit 1')).rows.length){
    const hash=await hashPassword(credentials.LOCAL_PASSWORD);
    await db.transaction(async tx=>{
      await tx.query('insert into "user"(id,name,email,role) values ($1,$2,$3,$4)',["local-director","Руководитель",email,"admin"]);
      await tx.query("insert into account (id,account_id,provider_id,user_id,password,updated_at) values ('local-login','local-director','credential','local-director',$1,now())",[hash]);
      if(test){
        await tx.exec("insert into \"user\"(id,name,email,role) values('staff','Иван Петров','staff@rurik.test','manager'); insert into document(title,mime,size,created_by) values('CRM-ONLY-TEST','text/plain',20,'local-director')");
        await tx.query("insert into account(id,account_id,provider_id,user_id,password,updated_at) values('staff-login','staff','credential','staff',$1,now())",[hash]);
      }
    });
  }
  console.log("База готова. Миграций", (await db.query("select count(*) as n from local_migrations")).rows[0].n);
  const children=[];
  let owner=null, active=false, closing=false;
  const frames=[];
  // PGlite has one backend. A fixture query between a child's Parse and Bind
  // would replace its unnamed statement. Queue the whole fixture operation
  // alongside IPC frames and run it only when the backend is idle.
  function fixtureOperation(run){
    return new Promise((resolve,reject)=>{
      frames.push({run,resolve,reject});
      void pump();
    });
  }
  const stop=async(code=0)=>{
    if(closing)return;
    closing=true;
    for(const c of children)if(!c.killed)c.kill();
    try{await db.close()}finally{process.exit(code)}
  };
  process.on("SIGINT",()=>stop());process.on("SIGTERM",()=>stop());
  async function pump(){
    if(active || closing)return;
    active=true;
    try{
      while(!closing){
        const index=frames.findIndex(x=>owner===null||x.child===owner);
        if(index<0)break;
        const [item]=frames.splice(index,1);
        if(item.run){
          try{item.resolve(await item.run())}catch(e){item.reject(e)}
          continue;
        }
        const {child,frame}=item;
        owner=child;
        const response=Buffer.from(await db.execProtocolRaw(frame));
        if(response.length)child.send({stream:response});
        // Only release the single backend after ReadyForQuery with an idle transaction.
        for(let i=0;i+5<=response.length;){
          const n=response.readUInt32BE(i+1);
          if(n<4)throw Error("Некорректный ответ БД");
          if(response[i]===90 && n===5 && response[i+5]===73)owner=null;
          i+=n+1;
        }
      }
    } catch(e){console.error("Ошибка работы БД",e.message.slice(0,100));await stop(1)}
    finally{active=false}
  }
  for(const [idx,surface] of ["crm","director"].entries()){
    const url=host(ports[idx]);
    const env={...process.env,PORT:String(ports[idx]),HOST:ip,APP_URL:url,NODE_ENV:"production",NEXT_TELEMETRY_DISABLED:"1",
      NEXT_DIST_DIR:dist,
      RURIK_PORTABLE:"1",RURIK_SURFACE:surface,RURIK_DIRECTOR_URL:host(ports[1]),RURIK_DIRECTOR:idx?"1":"0",RURIK_LOCAL_LLM:test?"0":(process.env.RURIK_LOCAL_LLM??"paused"),RURIK_INLINE_EXTRACT:"1",
      BETTER_AUTH_SECRET:credentials.BETTER_AUTH_SECRET,APP_ENCRYPTION_KEY:credentials.APP_ENCRYPTION_KEY,
      DATABASE_URL:"postgres://postgres@127.0.0.1:1/postgres",REDIS_URL:"redis://127.0.0.1:1",
      FILES_DIR:join(data,testCRM?"check-crm-files":test?"check-files":"files")};
    const c=fork(script,["--child"],{serialization:"advanced",windowsHide:true,env});
    children.push(c);
    c.on("exit",()=>{if(!closing)void stop(1)});
    let head=true, pending=Buffer.alloc(0);
    c.on("message",m=>{
      if(!m.stream)return;
      pending=Buffer.concat([pending,m.stream]);
      while(pending.length>=5){
        const n=head?pending.readUInt32BE():1+pending.readUInt32BE(1);
        if(n<4||n>33554432){void stop(1);return}
        if(pending.length<n)break;
        const frame=pending.subarray(0,n);
        pending=pending.subarray(n);
        if(!head&&frame[0]===88){void stop(1);return}
        head=false;frames.push({child:c,frame})
      }
      void pump();
    });
    let ok=false;
    for(let i=0;i<60&&!ok;i++){
      await new Promise(r=>setTimeout(r,500));
      try{const r=await fetch(url+"/login",{signal:AbortSignal.timeout(6000)});ok=r.ok&&(await r.text()).includes(idx?"Кабинет руководителя":"Вход в Рюрик")}catch{}
    }
    if(!ok){console.error("Нет ответа",url);return stop(1)}
    console.log("Готово",url+"/login")
  }
  if(test){
    try{
      if(testCRM){
        const {verifyDirectory}=await import("../tests/director/directory.mjs");
        await verifyDirectory(host(ports[0]),email,credentials.LOCAL_PASSWORD,db);
      }else{
        const {verify}=await import("../tests/director/portals.mjs");
        await verify(host(ports[0]),host(ports[1]),email,credentials.LOCAL_PASSWORD);
        const {verifyProjectReview}=await import("../tests/director/project-review.mjs");
        await verifyProjectReview(host(ports[0]),host(ports[1]),email,credentials.LOCAL_PASSWORD,
          run=>fixtureOperation(()=>db.transaction(run)));
      }
      console.log("PORTALS PASS");
      return stop();
    }catch(e){console.error("PORTALS FAIL",e.message.slice(0,420),e.stack?.slice(-270));return stop(1)}
  }
  if(process.send)process.send({ready:true});
  console.log("Локальная установка с собственной базой. Остановить — Ctrl+C.");
  process.on("message",m=>{if(m?.stop===true)void stop()});
  process.on("disconnect",()=>void stop());
}
if(process.argv.includes("--child"))await web();
else start().catch(e=>{console.error("Не удалось запустить",e.message.slice(0,300));process.exit(1)});
