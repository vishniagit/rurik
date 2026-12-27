import { dayKey } from "@/app/m/dates";
import { labels,materialKinds,shortDate,type View,type WorkTask } from "@/lib/director/types";
import type { Button,Reply } from "./transport";

export const key=(text:string,callback_data:string):Button=>({text,callback_data});
const back=[key("Меню","menu")];
const clip=(s:string,n=65)=>s.length>n ? s.slice(0,n-1)+"…" : s;
const project=(v:View,id:string|null)=>id ? v.projects.find(p=>p.id===id)?.name||"Недоступно" : "Общие";
const person=(v:View,id:string|null)=>id===v.me ? "Мне" : v.people.find(p=>p.id===id)?.name || "Исполнитель не указан";
const status=(v:View)=>project(v,v.projectId)+" · "+clip(v.chats.find(x=>x.id===v.chatId)?.name||"Беседа");
const entryName=(v:View,doc?:string)=>v.records.find(x=>x.id===doc && x.projectId===v.projectId && x.status==="confirmed" && materialKinds.includes(x.kind))?.title;

export function welcome(title:string):Reply{
  return {text:title+"\n\nНапишите вопрос или надиктуйте поручение. Сначала покажу черновики. Для сохранения нажмите кнопку под разбором.\n\n"+
    "/create Название — создать проект\n/new — новая беседа\n/tasks — задачи и поручения\n/draft — проверить черновики\n"+
    "/materials — выбрать документ для вопросов\n/save — сохранить последний ответ\n/listen — озвучить ответ при наличии локального голоса\n\n"+
    "PDF, DOCX, XLSX и TXT до 20 МБ сохраняются в материалах открытого проекта. Голосовые — до 3 минут.",
    keys:[[key("План на день","today"),key("Просрочено","late")],
      [key("Задачи","tasks"),key("На проверке","review")],
      [key("Проекты","projects"),key("Беседы","chats"),key("Общий чат","general")],
      [key("Память","memory"),key("Материалы","materials")],
      [key("Черновики","draft"),key("История","history"),key("Новый чат","new")]]};
}

export function menu(v:View,doc?:string){
  const name=entryName(v,doc);
  return welcome(status(v)+(name?"\nДокумент · "+name:""));
}

const size=4;
function pagination(mode:string,page:number,count:number){
  const pages:Button[]=[];
  if(page>0)pages.push(key("← Назад",mode+":"+(page-1)));
  if((page+1)*size<count)pages.push(key("Ещё →",mode+":"+(page+1)));
  return [...(pages.length?[pages]:[]),back];
}

export function draft(v:View,page=0):Reply{
  if(!v.items.length)return {text:"В этой беседе нет черновиков.",keys:[back]};
  const rows=v.items.slice(page*size,(page+1)*size);
  if(!rows.length)return draft(v);
  const lines=[status(v),"Черновики · "+v.items.length],keys:Button[][]=[];
  const target=v.chatId+":"+v.revision+":";
  for(const i of rows){
    const who=i.kind==="task" ? [person(v,i.assignee),shortDate(i.date),i.time].filter(Boolean).join(" · ") : "";
    const label=i.personal?"Личное":project(v,i.projectId);
    const needsEdit=i.missing.length>0 || i.title.length>500 || !!i.choice || ["replace","forget"].includes(i.kind);
    lines.push([i.n+". "+labels[i.kind]+" · "+label,clip(i.title,500),who,
      i.missing.length?"Уточните · "+i.missing.join(", "):needsEdit?"Проверьте изменения в кабинете.":""].filter(Boolean).join("\n"));
    keys.push([...(needsEdit ? [] : [key("Сохранить № "+i.n,"yes:"+target+i.n)]),
      key("Убрать № "+i.n,"no:"+target+i.n)]);
  }
  if(v.items.length>1 && rows.length===v.items.length && keys.every(row=>row.length===2))
    keys.push([key("Сохранить все · "+rows.length,"yes:"+target+"all")]);
  keys.push(...pagination("draft",page,v.items.length));
  return {text:lines.join("\n\n"),keys};
}

export function chooseDraft(v:View,callback:string){
  const match=/^(yes|no):([0-9a-f-]{36}):(\d+):(\d+|all)$/.exec(callback);
  if(!match || match[2]!==v.chatId || Number(match[3])!==v.revision)return null;
  const itemIndex=v.items.findIndex(i=>i.n===Number(match[4]));
  if(match[4]!=="all" && itemIndex<0)return null;
  const shown=draft(v,Math.max(0,Math.floor(itemIndex/size)));
  if(!shown.keys?.flat().some(b=>b.callback_data===callback))return null;
  return {op:match[1]==="yes"?"confirm" as const:"dismiss" as const,
    ids:match[4]==="all" ? v.items.map(i=>i.id) : [v.items[itemIndex].id]};
}

export function taskSummary(v:View,t:WorkTask){
  return [t.title,project(v,t.projectId),person(v,t.assignee),shortDate(t.date),t.time,
    t.status==="review"?"На проверке":t.overdue?"Просрочено":""].filter(Boolean).join(" · ");
}
export function listing(v:View,mode:string,page:number,doc?:string):Reply{
  const labels:Record<string,string>={today:"План на день",tasks:"Задачи",late:"Просрочено",review:"На проверке",
    delegated:"Мои поручения",projects:"Проекты",chats:"Беседы",materials:"Материалы",memory:"Память",history:"История"};
  const today=dayKey(new Date());
  const rows:{line:string;button?:Button}[]=[];
  const keys:Button[][]=[];
  if(mode==="projects"){
    keys.push([key("Общий чат","general")]);
    for(const p of v.projects.filter(p=>!p.archived))rows.push({line:p.name,button:key(clip(p.name,42),"project:"+p.id)});
  }else if(mode==="chats"){
    keys.push([key("Новая беседа","new")]);
    for(const c of v.chats.filter(c=>c.projectId===v.projectId))
      rows.push({line:c.name,button:key(clip(c.name,42),"chat:"+c.id)});
  }else if(mode==="history"){
    for(const t of [...v.turns].reverse())rows.push({line:"Вы · "+clip(t.query,250)+"\nРюрик · "+clip(t.answer,500)});
  }else if(mode==="memory" || mode==="materials"){
    if(doc)keys.push([key("Снять выбор документа","unselect")]);
    for(const m of v.records.filter(m=>m.projectId===v.projectId && m.status!=="replaced" &&
       (mode==="materials" ? materialKinds.includes(m.kind) : !materialKinds.includes(m.kind) && m.status==="confirmed"))){
      const state=m.status==="confirmed" ? "" : m.status==="pending"?" · обработка":" · текст недоступен";
      rows.push({line:clip(m.title,500)+state,button:mode==="materials" && !state ? key(clip(m.title,42),"doc:"+m.id) : undefined});
    }
  }else{
    for(const t of v.tasks){
      if(v.projectId && t.projectId!==v.projectId)continue;
      if(t.assignee!==v.me && t.reviewer!==v.me)continue;
      if(mode==="today" && !(t.assignee===v.me && t.status==="open" && (t.date===today||t.overdue)))continue;
      if(mode==="late" && !t.overdue)continue;
      if(mode==="review" && !(t.reviewer===v.me && t.status==="review"))continue;
      if(mode==="delegated" && t.reviewer!==v.me)continue;
      rows.push({line:clip(taskSummary(v,t),600),button:key(clip(t.title,42),"task:"+t.id)});
    }
  }
  const i=page*size;
  if(i && i>=rows.length)return listing(v,mode,0,doc);
  const visible=rows.slice(i,i+size);
  for(const row of visible)if(row.button)keys.push([row.button]);
  keys.push(...pagination(mode,page,rows.length));
  const title=status(v)+"\n"+labels[mode]+" · "+rows.length;
  return {text:title+"\n\n"+(visible.map((r,j)=>(i+j+1)+". "+r.line).join("\n\n") || "Пока нет записей."),keys};
}
