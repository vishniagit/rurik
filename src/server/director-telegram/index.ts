import { sql } from "drizzle-orm";
import { db } from "@/db";
import { DirectorError } from "@/lib/director/types";
import { authorize,begin,connect,finish,heartbeat,linkBot,readCursor,type Connection } from "./session";
import { BotUnavailable,privateEvent,telegram,type Telegram,type Reply } from "./transport";
import { dialog, welcome } from "./dialog";

const host=globalThis as typeof globalThis & {rurikDirectorBot?:AbortController};

export async function pollOnce(c:Connection,api:Telegram,signal:AbortSignal){
  const cursor=await readCursor(c);
  const updates=await api.updates(cursor.offset);
  if(!updates.length && !signal.aborted)await heartbeat(c);
  for(const update of updates){
    if(signal.aborted)return;
    const event=privateEvent(update,c.botId);
    const current=await begin(c,update.update_id);
    if(!current?.pending)continue;
    const position={chatId:current.chatId,document:current.document,action:current.action};
    const requestId=current.pending.requestId;
    let reply:Reply|undefined;
    let error:string|undefined;
    try{
      if(!event)continue;
      const code=event.text?.trim().match(/^\/start\s+([A-Za-z0-9_-]{20,64})$/)?.[1];
      if(code){
        if(!await linkBot(c,code,event.userId))continue;
        c.telegramId=event.userId;
        c.linkedAt=new Date().toISOString();
        reply=welcome("С этим личным чатом связан кабинет руководителя.");
      } else {
        if(event.userId!==c.telegramId || !(event.at>=Math.floor(Date.parse(c.linkedAt||"")/1000)))continue;
        const authorized=async()=>!signal.aborted && await authorize(c,event.userId);
        if(!await authorized())continue;
        if(event.callbackId)await api.ack(event.callbackId);
        try{
          reply=await dialog(c.actor,position,event,requestId,api,authorized);
        } catch(e) {
          if(e instanceof BotUnavailable)error=e.message;
          reply = {
            text:e instanceof DirectorError ? e.message :
              "Не удалось выполнить запрос. Проверьте /draft и /tasks перед повтором. Для смены беседы выберите /chats.",
          };
        }
      }
      // A pairing can be revoked while a model is working.
      if(reply && !signal.aborted && await authorize(c,event.userId))await api.send(event.userId,reply);
    } catch(e) {
      error=e instanceof BotUnavailable ? e.message : "Не удалось обработать сообщение. Проверьте привязку и состояние кабинета.";
      if (e instanceof BotUnavailable) throw e;
    } finally {
      await finish(c,update.update_id,position,error);
    }
  }
}

export function startDirectorBot(){
  if(host.rurikDirectorBot || process.env.RURIK_SURFACE!=="director" || process.env.RURIK_DIRECTOR_BOT_POLLING==="0")
    return ()=>{};
  const controller=host.rurikDirectorBot=new AbortController();
  const signal=controller.signal;
  let timer:ReturnType<typeof setTimeout>;
  let ready=false;
  const schedule=(delay:number)=>{
    if(!signal.aborted)timer=setTimeout(()=>void tick(),delay).unref();
  };
  async function tick(){
    let c:Connection|null=null;
    try{
      if(!ready){
        const result=await db.execute(sql`select to_regclass('public.director_turn') is not null and to_regclass('public.app_setting') is not null as ready`);
        if(!result[0]?.ready)return schedule(15000);
        ready=true;
      }
      c=await connect();
      if(!c)return schedule(15000);
      await pollOnce(c,telegram(c.token,c.proxyUrl,signal),signal);
      schedule(250);
    } catch(e) {
      const problem=e instanceof BotUnavailable ? e : null;
      if(c && !signal.aborted)await heartbeat(c,problem?.message || "Проверьте доступность службы Telegram.").catch(()=>{});
      schedule(Math.max(10000,(problem?.delay||15)*1000));
    }
  }
  schedule(3000);
  return ()=>{
    clearTimeout(timer);
    controller.abort();
    if(host.rurikDirectorBot===controller)delete host.rurikDirectorBot;
  };
}
