import { sql } from "drizzle-orm";
import { db } from "@/db";
import { DirectorError } from "@/lib/director/types";
import type { BotAccount } from "@/lib/settings/store";
import { handle } from "@/server/director/service";
import { authorize,begin,connect,finish,heartbeat,linkBot,positionOf,readCursor,type Connection,type Position } from "./session";
import { BotUnavailable,privateEvent,telegram,type Telegram,type Reply } from "./transport";
import { dialog, welcome } from "./dialog";
import { groupUpdate, refreshPeople, sortGroups } from "./groups";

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
    let changed:{account:BotAccount;position:Position}|null=null;
    const requestId=current.pending.requestId;
    let reply:Reply|undefined;
    let error:string|undefined;
    try{
      if(!event){
        await groupUpdate(c,update);
        continue;
      }
      const code=event.text?.trim().match(/^\/start\s+([A-Za-z0-9_-]{20,64})$/)?.[1];
      if(code){
        if(!await linkBot(c,code,event.userId,event.name))continue;
        const account=await authorize(c,event.userId);
        if(!account)continue;
        changed={account,position:{}};
        // A chat of its own: accounts share projects and tasks, but not the open conversation and its drafts.
        const own=await handle(c.actor,{cmd:{op:"new",id:requestId,projectId:null},requestId});
        changed.position.chatId=own.chatId;
        reply=welcome("С этим личным чатом связан кабинет руководителя.");
      } else {
        const account=await authorize(c,event.userId);
        if(signal.aborted || !account || !(event.at>=Math.floor(Date.parse(account.linkedAt)/1000)))continue;
        const authorized=async()=>!signal.aborted && (await authorize(c,event.userId))?.key===account.key;
        const position=positionOf(current,account);
        changed={account,position};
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
      await finish(c,update.update_id,changed,error);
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
  // Sorting waits for a model, so it must not hold up private messages.
  let sorter:ReturnType<typeof setTimeout>;
  const later=()=>{if(!signal.aborted)sorter=setTimeout(()=>void sort(),20000).unref();};
  async function sort(){
    try{
      const c=ready ? await connect() : null;
      if(c){
        const api=telegram(c.token,c.proxyUrl,signal);
        await refreshPeople(c,api);
        await sortGroups(c,api,signal);
      }
    } catch { console.warn("Telegram: не удалось проверить сообщения групп."); }
    later();
  }
  later();
  return ()=>{
    clearTimeout(timer);
    clearTimeout(sorter);
    controller.abort();
    if(host.rurikDirectorBot===controller)delete host.rurikDirectorBot;
  };
}
