"use client";
import {useEffect, useMemo, useRef, useState} from "react";
import {Archive, AudioLines, BookOpen, ChevronRight, FileText, Lightbulb, ListChecks, MessagesSquare, Search} from "lucide-react";
import {hashtags,sections,type Section,type SearchResult,type TopicHit} from "@/lib/director/topics";
import {type Entry} from "@/lib/director/types";
import {Modal,projectName,taskLink,type Ready} from "./panels";
import "./topics.css";

const icons={project:BookOpen,material:FileText,transcript:AudioLines,message:MessagesSquare,task:ListChecks,memory:Lightbulb};
const kinds={project:"Проект",material:"Материал",transcript:"Расшифровка",message:"Беседа",task:"Задача",memory:"Память"};
type Props={
  h:Ready;
  close:()=>void;
  select:(entry:Entry,line?:number)=>void;
  chat:(turn?:string)=>void;
  transcribe:()=>void;
};

export function Topics({h,close,select,chat,transcribe}:Props){
  const v=h.view;
  const [text,setText]=useState("");
  const [section,setSection]=useState<Section>("all");
  const [area,setArea]=useState("*");
  const [key,setKey]=useState(0);
  const [offset,setOffset]=useState(0);
  const [result,setResult]=useState<SearchResult>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const input=useRef<HTMLInputElement>(null);
  const q=text.trim();
  const projectId=area==="*" ? undefined : area==="" ? null : area;
  const {tags,recent}=useMemo(()=>{
    const records=v.records.filter(r=>r.status==="confirmed" && (projectId===undefined||r.projectId===projectId));
    const labels=new Set<string>();
    for(const record of records){
      for(const tag of hashtags(record.body))labels.add(tag);
      if(labels.size>=12)break;
    }
    return {tags:[...labels].slice(0,12),recent:records.filter(r=>r.folder==="Расшифровки").slice(0,5)};
  },[v.records,projectId]);
  const search=(s:string)=>{setKey(k=>k+1);setText(s);setOffset(0);setResult(undefined);setError("");};
  useEffect(()=>{
    input.current?.focus();
  },[]);
  useEffect(()=>{
    if(q.length<2)return;
    const abort=new AbortController();
    const timer=setTimeout(async()=>{
      try{
        const r=await fetch("/api/director",{
          method:"POST",headers:{"Content-Type":"application/json"},redirect:"error",cache:"no-store",
          signal:abort.signal,body:JSON.stringify({op:"topics",query:q,section,projectId,offset})
        });
        if(!r.ok)throw Error();
        const next:SearchResult=await r.json();
        if(!abort.signal.aborted)setResult(prev=>({...next,hits:offset && prev?[...prev.hits,...next.hits]:next.hits}));
      }catch{if(!abort.signal.aborted)setError("Поиск недоступен. Проверьте соединение и повторите.");}
    },250);
    return ()=>{clearTimeout(timer);abort.abort()};
  },[q,section,projectId,key,offset]);
  const open=async(hit:TopicHit)=>{
    if(h.busy || busy)return;
    setError("");
    if(hit.kind==="project" || hit.kind==="message"){
      setBusy(true);
      const next=await h.change(hit.kind==="project"?{op:"open",projectId:hit.projectId}:{op:"open",source:hit.id});
      setBusy(false);
      if(!next || (hit.kind==="message" && !next.turns.some(t=>t.id===hit.id))){
        setError("Нет доступа к этой беседе. Повторите поиск.");return;
      }
      if(!input.current)return;
      close();chat(hit.kind==="message"?hit.id:undefined);
    }else{
      const entry=v.records.find(r=>r.id===hit.id && r.version===hit.version);
      if(!entry){setError("Материал изменился. Обновите кабинет.");return;}
      close();select(entry,hit.line);
    }
  };
  const display=(hit:TopicHit)=>{
    const Icon=icons[hit.kind];
    const label=hit.kind==="project"?"Проект":projectName(v,hit.projectId)+" · "+kinds[hit.kind];
    const content=<><Icon/><span><small>{label}</small><strong>{hit.title}</strong>
      {hit.excerpt&&<span>{hit.excerpt}</span>}</span><ChevronRight/></>;
    const task=hit.kind==="task"?v.tasks.find(t=>t.id===hit.id):undefined;
    return task?<a key={hit.id} href={taskLink(v,task)}>{content}</a>:
      <button key={hit.kind+hit.id} disabled={busy||h.busy||hit.kind==="task"} onClick={()=>void open(hit)}>{content}</button>;
  };
  const project=(id:string|null)=>void open({id:id||"general",kind:"project",projectId:id,title:"",excerpt:""});
  return <Modal title="Поиск по темам" close={close}>
    <div className="dh-topics">
      <div className="dh-search-field"><Search/><input ref={input} type="search" maxLength={100}
        aria-label="Найти" placeholder="Тема, фраза или #метка" value={text} onChange={e=>search(e.target.value)}/></div>
      <div className="dh-search-controls">
        <select aria-label="Область поиска" value={area} onChange={e=>{search(text);setArea(e.target.value)}}>
          <option value="*">Все проекты</option>
          <option value="">Общий чат</option>
          {v.projects.map(p=><option key={p.id} value={p.id}>{p.name}{p.archived?" · Архив":""}</option>)}
        </select>
        <select aria-label="Раздел поиска" value={section} onChange={e=>{search(text);setSection(e.target.value as Section)}}>
          {Object.entries(sections).map(([id,title])=><option key={id} value={id}>{title}</option>)}
        </select>
      </div>
      {tags.length>0&&<div className="dh-topic-tags" aria-label="Темы">{tags.map(tag=>
        <button key={tag} aria-pressed={q===tag} onClick={()=>{search(q===tag?"":tag);input.current?.focus()}}>{tag}</button>)}</div>}
      {error&&<div role="alert">{error} <button onClick={()=>{setError("");setKey(k=>k+1);setResult(undefined);setOffset(0)}}>Повторить поиск</button></div>}
      {q.length>=2 ? <>
        {!error&&<p role="status">{!result?"Ищу…":result.total?"Найдено · "+result.total:"Совпадений нет. Измените запрос или раздел."}</p>}
        <div className="dh-topic-list">{result?.hits.map(display)}</div>
        {result && result.hits.length<result.total && <button disabled={offset>=result.hits.length} onClick={()=>setOffset(result.hits.length)}>Показать ещё</button>}
      </> : <>
        {q&&<p role="status">Введите хотя бы два символа.</p>}
        {(section==="all"||section==="transcript")&&<>
          <button className="dh-record-meeting" onClick={transcribe}><AudioLines/>Расшифровать встречу</button>
          {!!recent.length&&<div className="dh-topic-list">{recent.map(r=>display({kind:"transcript",title:r.title,id:r.id,version:r.version,projectId:r.projectId,excerpt:r.body.slice(0,98)}))}</div>}
        </>}
        {(section==="all"||section==="project")?<div className="dh-project-list">
          {(!projectId)&&<button onClick={()=>project(null)}><MessagesSquare/>Общий чат</button>}
          {v.projects.filter(p=>projectId===undefined||p.id===projectId).map(p=>
            <button key={p.id} onClick={()=>project(p.id)}>{p.archived?<Archive/>:<BookOpen/>}{p.name}{p.archived?" · Архив":""}</button>)}
        </div>:<p>Для поиска в выбранном разделе введите тему или фразу.</p>}
      </>}
    </div>
  </Modal>;
}
