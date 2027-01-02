"use client";
import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import {ArrowUpRight,AudioLines,CalendarDays,ChevronRight,Clock3,Folder,FolderPlus,History,Inbox,Layers3,ListPlus,MessageSquare,Mic,Plus,RefreshCw,Settings2,Sparkles,Volume2,UserRoundCheck} from "lucide-react";
import {taskLead} from "./use-chat";
import {dayTitle} from "../dates";
import {shortDate} from "@/lib/director/types";
import {type Ready,Modal,taskLink} from "./panels";
import {operationId} from "@/lib/director/id";
import {TelegramSettings} from "./telegram-settings";
import {MicTest,ModelTest} from "./diagnostics";

type Actions={h:Ready;show:(modal:string)=>void;select:(id:string|null)=>void;chat:()=>void;transcribe:()=>void};
export function Sidebar({h,show,select,chat,transcribe}:Actions) {
  const [el,setEl]=useState<HTMLElement|null>(null);
  useEffect(()=>{
    const id=requestAnimationFrame(()=>setEl(document.getElementById("director-sidebar")));
    return ()=>cancelAnimationFrame(id);
  },[]);
  const v=h.view;
  if(!el)return null;
  const projects=v.projects.filter(x=>!x.archived);
  const recent=v.chats.filter(c=>c.name!=="Новая беседа" || c.id===v.chatId).slice(0,7);
  return createPortal(<div className="dh dh-rail">
    <button className="dh-primary" disabled={h.busy} onClick={()=>{chat();void h.change({op:"new",projectId:v.projectId,id:operationId()})}}><Plus/>Новый чат</button>
    <div className="dh-rail-content">
      <button onClick={transcribe}><AudioLines/><span>Расшифровать встречу</span></button>
      <header><h2>Проекты</h2><button aria-label="Создать проект" title="Создать проект" onClick={()=>show("new")}><FolderPlus/></button></header>
      <button disabled={h.busy} aria-pressed={!v.projectId} onClick={()=>select(null)}><Inbox/><span>Общий чат</span></button>
      {projects.slice(0,7).map((pr,i)=><button disabled={h.busy} key={pr.id} title={pr.name} aria-pressed={pr.id===v.projectId} onClick={()=>select(pr.id)}>
        <Folder data-tone={i%3}/><span>{pr.name}</span><small>{v.tasks.filter(t=>t.projectId===pr.id).length||""}</small>
      </button>)}
      {!projects.length&&<button onClick={()=>show("new")}><Plus/>Добавить проект</button>}
      {projects.length>0&&<button onClick={()=>show("projects")}>Все проекты<ChevronRight/></button>}
      {recent.length>0&&<><header><h2>Недавние беседы</h2><button aria-label="История бесед" onClick={()=>show("history")}><History/></button></header>
      {recent.map(c=><button className="dx-recent" disabled={h.busy} key={c.id} title={c.name} aria-current={c.id===v.chatId?"true":undefined} onClick={()=>{chat();void h.change({op:"open",chatId:c.id})}}><MessageSquare/><span>{c.name}<small>{v.projects.find(p=>p.id===c.projectId)?.name || "Общий чат"}</small></span></button>)}</>}
    </div>
    <button className="dh-rail-bottom" onClick={()=>show("history")}><Settings2/>Настройки кабинета</button>
  </div>,el);
}

export function Services({h,close}:{h:Ready;close:()=>void}){
  const info=h.services;
  return <Modal title={h.view.tasksOnly?"ИИ, голос и Telegram":"ИИ и голос"} close={close}>
    <p>{info?.standalone?"Автономная база на этом компьютере. Задачи не передаются в основную установку.":"Состояние сервисов этого кабинета"}</p>
    {h.view.tasksOnly && <TelegramSettings/>}
    <section className="dh-service"><Sparkles/><div><b>Модель для ответов</b>
      <p>{info?.model|| (h.checking?"Проверяю соединение…":!info?"Нет ответа от сервера.":info.enabled?"Модель не ответила. Доступны команды, поиск по материалам и задачи.":"Включён разбор по правилам. Модель отключена.")}</p>
      <p>План дня, время и текущий проект можно узнать без ожидания ИИ.</p>
      {info?.enabled&&<ModelTest refresh={h.checkServices}/>}</div></section>
    <section className="dh-service"><Mic/><div><b>Распознавание речи</b>
      <p>{!h.secure?"Откройте кабинет через HTTPS или на этом компьютере.":h.serverSpeech?"Речь распознаёт Whisper на сервере.":h.pack==="available"?"Русская речь распознаётся на устройстве.":h.pack==="downloading"?"Загружается русский язык.":"Для диктовки нужен Whisper или русский язык распознавания в браузере."}</p>
      {h.secure&&!h.serverSpeech&&h.pack==="downloadable"&&<button className="dh-primary" onClick={h.installPack} disabled={h.installing}>{h.installing?"Загрузка…":"Установить русский язык"}</button>}
      <MicTest h={h}/></div></section>
    <section className="dh-service"><Volume2/><div><b>Озвучка ответов</b>
      <p>{h.voiceOutput?"Русский голос установлен на устройстве.":info?.tts?(info.standalone?"Доступна локальная озвучка Windows.":"Настроен локальный сервер речи."):"Установите русский голос в системе или подключите сервер озвучки. Ответы доступны текстом."}</p>
      {h.canSpeak&&<button onClick={()=>h.playing?h.stopSound():void h.speak("Добрый день. Рюрик на связи.")}>{h.playing?"Остановить":"Проверить звук"}</button>}</div></section>
    <button className="dh-primary" disabled={h.checking} onClick={h.checkServices}><RefreshCw/>{h.checking?"Проверяю…":"Проверить снова"}</button>
  </Modal>
}

export function Overview({h,today,show,ask,openTasks,compose,voice}:{h:Ready;today:string;show:(s:string)=>void;ask:(q:string)=>void;openTasks:()=>void;compose:(text:string)=>void;voice:()=>void}){
  const v=h.view;
  const project=v.projects.find(p=>p.id===v.projectId);
  const tasks=v.tasks.filter(t=>!project||t.projectId===project.id);
  const mine=tasks.filter(t=>t.assignee===v.me&&t.status==="open");
  const due=mine.filter(t=>t.date===today&&!t.overdue);
  const late=mine.filter(t=>t.overdue);
  const review=tasks.filter(t=>t.reviewer===v.me&&t.status==="review");
  const next=review[0]||late[0]||due[0]||mine[0];
  const hasContext=!!v.records.find(x=>x.projectId===v.projectId&&x.status==="confirmed");
  return <div className="dh-intro">
    <div className="dh-date"><span className="dh-mark"><Sparkles/></span>{dayTitle(today)}</div>
    <h1>{project?"Что сделаем по проекту?":"Что сегодня в приоритете?"}</h1>
    <p>{project?.goal || "Скажите, что сделать и кому поручить. Срок можно уточнить следующей фразой."}</p>
    <div className="dh-start">
      <button onClick={()=>show("day")}><CalendarDays/><span>План на день</span><strong>{due.length+late.length}</strong></button>
      <button onClick={()=>show("late")}><Clock3/><span>Просрочено</span><strong data-alert={late.length>0}>{late.length}</strong></button>
      <button onClick={()=>show("review")}><Layers3/><span>На проверке</span><strong>{review.length}</strong></button>
    </div>
    {next&&<a className="dh-next" href={taskLink(v,next)}><span><small>{next.status==="review"?"Проверить результат":next.overdue?"Пропущен срок":"Ближайшая задача"} · {shortDate(next.date)} {next.time}</small><b>{next.title}</b></span><ArrowUpRight/></a>}
    <button className="dc-talk-start" type="button" disabled={h.busy || h.phase!=="off" || !!h.doc || !!h.text.trim()}
      onClick={()=>{
        h.selectAgent("coordinator");
        if (h.canListen) void h.toggle(true);
        else compose("");
      }}>
      <span className="dc-emblem"><UserRoundCheck aria-hidden/></span>
      <span><b>{h.canListen ? "Обсудить поручение" : "Поручение в чате"}</b>
        <small>{h.canListen ? "Координатор включит микрофон и уточнит детали" : "Координатор уточнит исполнителя и срок"}</small>
      </span>
      {h.canListen ? <AudioLines aria-hidden/> : <ChevronRight aria-hidden/>}
    </button>
    <div className="dx-start-actions">
      <button disabled={h.busy || h.phase!=="off"} onClick={()=>compose(taskLead)}><ListPlus/><span>Новая задача</span></button>
      <button disabled={h.busy || h.phase!=="off"} onClick={voice}><Mic/><span>{h.canListen?"Задача голосом":"Настроить голос"}</span></button>
      <button disabled={h.busy || h.phase!=="off"} onClick={()=>show("agents")}><Sparkles/><span>Агенты</span></button>
    </div>
    <div className="dh-starters">
      {hasContext?<button onClick={()=>ask("Где мы остановились?")}><History/>Вспомнить решения<ChevronRight/></button>:<button onClick={()=>show("material")}><Plus/>Добавить материал<ChevronRight/></button>}
      <button onClick={project?openTasks:()=>show("new")}><FolderPlus/>{project?"Задачи проекта":"Создать проект"}<ChevronRight/></button>
    </div>
  </div>
}
export function Daily({h,today,mode,close}:{h:Ready;today:string;mode:string;close:()=>void}){
  const v=h.view;
  const groups=[
    {key:"late",title:"Просрочено",rows:v.tasks.filter(t=>t.assignee===v.me&&t.overdue&&t.status==="open")},
    {key:"today",title:"Сегодня",rows:v.tasks.filter(t=>t.assignee===v.me&&t.date===today&&!t.overdue&&t.status==="open")},
    {key:"review",title:"На проверке",rows:v.tasks.filter(t=>t.reviewer===v.me&&t.status==="review")}
  ];
  return <Modal title={groups.find(g=>g.key===mode)?.title||"План на день"} close={close}>
    <p>{dayTitle(today)} · {v.projects.find(p=>p.id===v.projectId)?.name||"Все проекты"}</p>
    {groups.filter(g=>mode==="day"||mode===g.key).map(g=>{
      const rows=g.rows.filter(t=>!v.projectId||v.projectId===t.projectId);
      return <section className="dh-agenda" key={g.key}>
        <h3>{g.title} <small>{rows.length}</small></h3>
        {!rows.length&&<p>{g.key==="review"?"Результатов для проверки пока нет.":g.key==="late"?"Просроченных задач нет.":"На сегодня задачи не назначены."}</p>}
        {rows.map(t=><a href={taskLink(v,t)} key={t.id}><b>{t.title}</b><span>{t.assignee!==v.me?v.people.find(x=>x.id===t.assignee)?.name+" · ":""}{shortDate(t.date)} {t.time}</span></a>)}
      </section>
    })}
    <a className="dh-primary" href={mode==="review"?"/m/tasks?seg=delegated":"/m/tasks"}>{mode==="review"?"Проверить поручения":"Открыть все задачи"}<ChevronRight/></a>
  </Modal>
}
