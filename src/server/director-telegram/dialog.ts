import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { task } from "@/db/schema";
import { envelope, materialKinds, DirectorError, type Command, type View } from "@/lib/director/types";
import { handle } from "@/server/director/service";
import type { Actor } from "@/server/director/access";
import { acceptTask, ackTask, isDelegated, returnTask, submitTask } from "@/server/task-flow";
import { setTaskDone } from "@/server/tasks";
import { type Event,type Telegram,type Reply,type Button } from "./transport";
import { type Position } from "./session";
import { chooseDraft, draft, key, listing, menu, taskSummary } from "./views";
import { listen, material, voiceText } from "./attachments";
export {welcome} from "./views";

const stale="Сведения изменились. Откройте свежий список.";
const uuid=z.uuid();
async function action(
  who:Actor,v:View,position:Position,callback:string,note:string,authorized:()=>Promise<boolean>
):Promise<Reply>{
  const [op,id,stamp]=callback.split(":");
  const visible=v.tasks.find(t=>t.id===id && (!v.projectId || t.projectId===v.projectId));
  if(!visible || (visible.reviewer!==who.id && visible.assignee!==who.id))return {text:stale};
  const [t]=await db.select().from(task).where(eq(task.id,id));
  if(!t || t.status==="done" || t.status!==visible.status || t.assigneeId!==visible.assignee ||
      t.reviewBy!==visible.reviewer || t.isPrivate!==visible.personal || t.title!==visible.title ||
      (t.isPrivate && t.assigneeId!==who.id))return {text:stale};
  const suffix=id+":"+t.updatedAt.getTime();
  const mine=t.assigneeId===who.id && t.status==="open";
  const review=t.reviewBy===who.id && t.status==="review" && isDelegated(t);
  const own=mine && !isDelegated(t);
  if(op==="task"){
    const keys:Button[][]=[];
    if(own)keys.push([key("Завершить задачу","done:"+suffix)]);
    if(mine && !own){
      if(!t.ackAt)keys.push([key("Принять в работу","ack:"+suffix)]);
      keys.push([key("Сдать результат","result:"+suffix)]);
    }
    if(review)keys.push([key("Принять результат","accept:"+suffix),key("Вернуть","return:"+suffix)]);
    keys.push([key("К задачам","tasks")]);
    return {text:[taskSummary(v,visible),review && t.result?"Результат\n"+t.result:"",
      mine && t.reviewNote?"На доработку\n"+t.reviewNote:""].filter(Boolean).join("\n\n"),keys};
  }
  if(String(t.updatedAt.getTime())!==stamp || !await authorized())return {text:stale};
  if((op==="result" && mine && !own) || (op==="return" && review)){
    if(!note || note.trim().length<3 || note.length>1000){
      position.action={key:callback,expires:Date.now()+600000};
      return {text:"«"+t.title+"»\nВ течение 10 минут отправьте /"+op+(op==="return"?" и замечание.":" и описание результата.")+
        " От 3 до 1000 знаков. Для отмены — /cancel."};
    }
    const result=op==="result" ? await submitTask(id,who,note) : await returnTask(id,who,note);
    return {text:result.message||result.error||stale};
  }
  if(op==="done" && own)return {text:await setTaskDone(id,true,who.id) ? "Задача выполнена." : stale};
  if(op==="ack" && mine && !own || op==="accept" && review){
    const r=op==="ack" ? await ackTask(id,who) : await acceptTask(id,who);
    return {text:r.message||r.error||stale};
  }
  return {text:stale};
}

export async function dialog(actor:Actor,position:Position,event:Event,requestId:string,api:Telegram,authorized:()=>Promise<boolean>):Promise<Reply>{
  const raw=event.text?.trim()||"";
  const typed=/^\/([a-z]+)(?:\s+([\s\S]*))?$/i.exec(raw);
  const command=event.callback || typed?.[1].toLowerCase() || "";
  const [mode,param]=command.split(":");
  const value=typed?.[2]?.trim()||"";
  const run=async(cmd:Command,view?:View)=>{
    if(!await authorized())throw new DirectorError("Доступ к кабинету отключён.");
    const result=await handle(actor,envelope.parse({cmd,chatId:view?.chatId,revision:view?.revision,requestId}));
    if(result.chatId!==position.chatId){position.chatId=result.chatId;position.document=undefined;position.action=undefined;}
    return result;
  };
  if(mode==="general")return menu(await run({op:"open",projectId:null}));
  if(mode==="project" && uuid.safeParse(param).success)return menu(await run({op:"open",projectId:param}));
  if(mode==="chat" && uuid.safeParse(param).success)return menu(await run({op:"open",chatId:param}));
  if(mode==="create"){
    if(!value || value.length>100)return {text:"Укажите название до 100 знаков. Например, /create Новый склад"};
    return menu(await run({op:"project",value:{name:value,aliases:[],goal:"",archived:false,members:{},clientId:null,dealId:null}}));
  }
  let v:View;
  try {v=await run({op:"open",chatId:position.chatId});}
  catch(e) {
    if(e instanceof DirectorError) {
      position.chatId=position.document=position.action=undefined;
      return {text:"Беседа недоступна. Выберите /projects или /general."};
    }
    throw e;
  }
  const pending=position.action;
  position.action=undefined;
  if(!event.callback && (mode==="return" || mode==="result")){
    if(!pending || pending.expires<Date.now() || !pending.key.startsWith(mode+":"))
      return {text:"Откройте нужную задачу через /tasks и выберите действие."};
    return action(actor,v,position,pending.key,value,authorized);
  }
  if(event.callback && ["task","done","ack","accept","result","return"].includes(mode) && uuid.safeParse(param).success)
    return action(actor,v,position,command,"",authorized);
  if(mode==="new")return menu(await run({op:"new",id:requestId,projectId:v.projectId}));
  if(mode==="cancel" || mode==="unselect")position.document=undefined;
  if(mode==="doc" || position.document){
    const doc=v.records.find(m=>m.id===(mode==="doc"?param:position.document) && m.status==="confirmed" &&
      m.projectId===v.projectId && materialKinds.includes(m.kind));
    if(!doc){
      position.document=undefined;
      return {text:"Материал изменился или больше недоступен. Выберите его заново через /materials."};
    }
    if(mode==="doc"){
      position.document=doc.id;
      return {text:"Вопросы по материалу «"+doc.title+"». Для выхода нажмите /unselect.",keys:[[key("Снять выбор","unselect")]]};
    }
  }
  if(["menu","start","help","cancel","unselect"].includes(mode))return menu(v,position.document);
  if(mode==="listen")return listen(v);
  const page=/^\d{1,5}$/.test(param) ? Number(param):0;
  if(["projects","chats","memory","materials","history","tasks","delegated","review","today","late"].includes(mode))
    return listing(v,mode,page,position.document);
  if(mode==="draft")return draft(v,page);
  if(event.callback && ["yes","no"].includes(mode)){
    const selected=chooseDraft(v,command);
    if(!selected)return {text:"Разбор изменился. Проверьте /draft. Повторно ничего не сохранено."};
    const updated=await run(selected,v);
    const line=selected.op==="confirm" ? updated.turns.at(-1)?.answer||"Сохранено." : "Пункт убран из разбора.";
    return updated.items.length ? withDraft(updated,line) : {text:line,keys:[[key("Задачи","tasks"),key("Меню","menu")]]};
  }
  if(mode==="save"){
    const last=v.turns.at(-1);
    if(!last)return {text:"Сначала задайте вопрос."};
    const updated=await run({op:"save",id:last.id},v);
    return {text:updated.turns.at(-1)?.answer||"Ответ добавлен в материалы."};
  }
  if(event.document)return material(event.document,api,v,requestId,authorized);
  if(event.callback || (raw.startsWith("/") && mode!=="task"))return menu(v,position.document);
  const line=event.voice ? await voiceText(event.voice,api) : mode==="task" ? (value?"Поставь мне "+value:"") : raw;
  if(!line)return {text:"Напишите задачу или вопрос, отправьте голосовое или выберите /help."};
  // Like voice, Telegram input must stay a proposal even if web auto-creation is enabled.
  // Never run a transcribed or pasted slash command, and never erase a browser draft.
  const updated=await run({op:"say",text:line,document:position.document,voice:true},v);
  const turn=updated.turns.at(-1);
  const refs=[...new Set((turn?.sources||[]).map(s=>s.label))].slice(0,5);
  const text=[event.voice?"Распознал\n"+line:"",turn?.answer||"Сообщение принято.",
    refs.length?"Источники\n"+refs.join("\n"):""].filter(Boolean).join("\n\n");
  const answer:Reply=updated.items.length ? withDraft(updated,text) :
    {text,keys:[[key("Меню","menu"),key("История","history")],...(position.document?[[key("Снять выбор документа","unselect")]]:[])]};
  if(event.voice)answer.wav=(await listen(updated).catch(()=>null))?.wav;
  return answer;
}

function withDraft(v:View,text:string){
  const block=draft(v);
  return {...block,text:text+"\n\n"+block.text};
}
