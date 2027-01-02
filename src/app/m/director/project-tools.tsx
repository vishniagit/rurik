"use client";

import { memo, useMemo, useState } from "react";
import {
  Archive, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronRight, CircleCheckBig, ClipboardList,
  FilePenLine, Folder, FolderOpen, FolderPlus, Inbox, Layers3, ListPlus, MessageSquare, Mic, Paperclip,
  ScanSearch, Search, Settings2, Sparkles, Target, Timer, WandSparkles, UserRoundCheck,
} from "lucide-react";
import { AGENTS, AGENT_MODES, type AgentMode } from "@/lib/director/agents";
import { type View, type Entry, labels, materialKinds, shortDate, writable } from "@/lib/director/types";
import { Modal, type Ready, projectName, taskLink } from "./panels";
import { taskLead } from "./use-chat";

const icons = { assistant: Sparkles, coordinator: UserRoundCheck, planner: ClipboardList, analyst: ScanSearch, editor: FilePenLine };
type Compose = (text: string) => void;
type Show = (modal: string) => void;

export function AgentControl({ h, show, compose }: { h: Ready; show: Show; compose: Compose }) {
  const Icon = icons[h.agent];
  return <>
    <button className="dx-switch" data-agent={h.agent} disabled={h.busy || h.phase !== "off"}
      aria-label={"Выбрать агента · " + AGENTS[h.agent].label} title="Выбрать агента для текста и голоса"
      onClick={() => show("agents")}><Icon /><span>{AGENTS[h.agent].label}</span><ChevronDown /></button>
    {!h.text.trim() && !h.doc && h.phase === "off" && h.agent !== "coordinator" &&
      <button className="dx-quick" disabled={h.busy} aria-label="Написать задачу" title="Задача в текущем чате"
        onClick={() => compose(taskLead)}><ListPlus/><span>Задача</span></button>}
  </>;
}

export function AgentPicker({ h, compose, close }: { h: Ready; compose: Compose; close: () => void }) {
  return <Modal title="Агенты" close={close}>
    <div className="dx-picker">
      <p>В каждой беседе по умолчанию отвечает Рюрик. Поручение можно дать ему прямо в разговоре.</p>
      {AGENT_MODES.map(mode => {
        const Icon = icons[mode], item = AGENTS[mode];
        return <button key={mode} type="button" aria-label={item.label} aria-pressed={mode === h.agent}
          disabled={h.busy} data-agent={mode} onClick={() => { h.selectAgent(mode); close(); compose(""); }}>
          <span className="dx-symbol"><Icon /></span>
          <span><b>{item.label}</b><small>{item.description}</small></span>
          {mode === h.agent ? <Check /> : <ChevronRight />}
        </button>;
      })}
      {!h.checking && !h.services?.model && <p role="status">Рюрик и Координатор разбирают поручения и без модели. Для свободных ответов нужно подключение к ИИ.</p>}
      {!h.text.trim() && !h.doc && <button className="dx-example" disabled={h.busy}
        onClick={() => { close(); compose(AGENTS[h.agent].prompt); }}>
        <WandSparkles/><span><small>Вставить пример запроса</small>{AGENTS[h.agent].prompt}</span>
      </button>}
    </div>
  </Modal>;
}

function projectStats(view: View) {
  const stats = new Map<string, { tasks: number; overdue: number; memory: number; files: number }>();
  for (const p of view.projects) stats.set(p.id, { tasks: 0, overdue: 0, memory: 0, files: 0 });
  for (const task of view.tasks) {
    const item = task.projectId && stats.get(task.projectId);
    if (item) { item.tasks++; if (task.overdue) item.overdue++; }
  }
  for (const rec of view.records) {
    const item = rec.projectId && stats.get(rec.projectId);
    if (item && rec.status === "confirmed") item[materialKinds.includes(rec.kind) ? "files" : "memory"]++;
  }
  return stats;
}

export function ProjectPicker({ h, select, show, close }: {
  h: Ready; select: (id: string | null) => void; show: Show; close: () => void;
}) {
  const [query, setQuery] = useState("");
  const view = h.view, stats = useMemo(() => projectStats(view), [view]);
  const rows = view.projects.filter(p => [p.name, p.goal, ...p.aliases].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b) => Number(a.archived)-Number(b.archived) || Number(b.id===view.projectId)-Number(a.id===view.projectId) || a.name.localeCompare(b.name, "ru"));
  return <Modal title="Проекты" close={close}>
    <div className="dx-picker">
      <label className="dx-search"><Search/><input type="search" aria-label="Поиск проектов" value={query} placeholder="Название или цель" onChange={e=>setQuery(e.target.value)}/></label>
      <button disabled={h.busy} aria-pressed={!view.projectId} onClick={() => select(null)}><Inbox/>Общий чат</button>
      {rows.map(pr => {
        const s = stats.get(pr.id)!;
        const Icon = pr.archived ? Archive : pr.id===view.projectId ? FolderOpen : Folder;
        return <div key={pr.id} className="dx-project-row">
          <button disabled={h.busy} aria-label={pr.name} aria-pressed={pr.id===view.projectId} onClick={() => select(pr.id)}>
            <span className="dx-symbol"><Icon/></span>
            <span><b>{pr.name}</b>
              {pr.goal && <small>{pr.goal}</small>}
              <small>{pr.archived ? "Архив · " : !writable(pr, view.me) ? "Чтение · " : ""}
                Задачи {s.tasks} · Память {s.memory} · Материалы {s.files}</small>
              {s.overdue>0 && <small className="dh-warn">Просрочено {s.overdue}</small>}
            </span>
          </button>
          {pr.createdBy === view.me && <button aria-label={"Настройки " + pr.name} onClick={() => show("edit-" + pr.id)}><Settings2/></button>}
        </div>;
      })}
      {!rows.length && <p>{query ? "Совпадений нет." : "Объедините задачи, беседы и файлы по одной теме."}</p>}
      <button className="dh-primary" disabled={h.busy} onClick={() => show("new")}><FolderPlus/>Новый проект</button>
    </div>
  </Modal>;
}

export function ConversationList({ h, open }: { h: Ready; open: (id: string) => void }) {
  const [query, setQuery] = useState("");
  const v = h.view;
  const options = v.chats.map(c => ({...c, project: c.projectId ? projectName(v,c.projectId) : "Общий чат"}))
    .filter(c => (c.name + " " + c.project).toLowerCase().includes(query.trim().toLowerCase()));
  return <section className="dx-chats">
    <h3>Все беседы <small>{v.chats.length}</small></h3>
    <label className="dx-search"><Search/><input type="search" aria-label="Найти беседу" value={query}
      placeholder="Беседа или проект" onChange={e=>setQuery(e.target.value)}/></label>
    <div>
      {options.map(c => <button key={c.id} aria-pressed={v.chatId===c.id} disabled={h.busy} onClick={()=>open(c.id)}>
        <MessageSquare/><span><b>{c.name}</b><small>{c.project}</small></span>{v.chatId===c.id && <Check/>}
      </button>)}
      {!options.length && <p>По названию ничего не найдено. Для поиска по сообщениям откройте «Поиск по темам».</p>}
    </div>
  </section>;
}

type SummaryProps = {
  view: View; today: string; busy: boolean; show: Show; go: (i: number) => void;
  inspect: (e: Entry) => void; compose: Compose; voice: () => void; mode: AgentMode; pick: (mode: AgentMode) => void;
};

/** Everything here comes from the current view. Opening a chat triggers no extra requests. */
export const ProjectSummary = memo(function ProjectSummary({ view: v, today, busy, show, go, inspect, compose, voice, mode, pick }: SummaryProps) {
  const active = v.projects.find(p => p.id === v.projectId);
  const tasks = useMemo(() => v.tasks.filter(t => active ? t.projectId === active.id : t.assignee === v.me || t.reviewer === v.me)
    .sort((a,b) => Number(b.overdue)-Number(a.overdue) || (a.date || "z").localeCompare(b.date || "z") || (a.time || "z").localeCompare(b.time || "z")), [active, v.me, v.tasks]);
  const rows = useMemo(() => v.records.filter(r => r.projectId === v.projectId && r.status === "confirmed"), [v.projectId,v.records]);
  const notes = useMemo(() => rows.filter(r=>!materialKinds.includes(r.kind)), [rows]);
  const counts = [
    {label:"Задачи", count:tasks.length, icon:CircleCheckBig, index:1},
    {label:"Память", count:notes.length, icon:BookOpen, index:3},
    {label:"Материалы", count:rows.length-notes.length, icon:Paperclip, index:2},
  ];
  return <aside className="dx-summary" aria-label={active ? "Сводка проекта" : "Сводка дня"}>
    <header>
      <div><Layers3/> {active ? "Проект" : "Мой день"}</div>
      <button onClick={()=>show("projects")} aria-label="Сменить проект"><ChevronDown/></button>
    </header>
    <h2>{active?.name || "Общий обзор"}</h2>
    {active?.goal && <p>{active.goal}</p>}
    <div className="dx-metrics">
      {counts.map(({label,count,icon:Icon,index})=><button key={label} onClick={()=>go(index)} aria-label={"Открыть раздел «"+label+"»"}>
        <Icon/><strong>{count}</strong><span>{label}</span>
      </button>)}
    </div>
    <section>
      <header><h3>Ближайшие задачи</h3><button onClick={()=>go(1)} aria-label="К списку задач"><ArrowUpRight/></button></header>
      {tasks.slice(0,3).map(t=><a key={t.id} href={taskLink(v,t)}><Timer/><span><b>{t.title}</b><small data-warn={t.overdue}>
        {t.overdue ? "Просрочено · " : t.status==="review" ? "На проверке · " : ""}{t.date === today ? "Сегодня" : shortDate(t.date)} {t.time}
      </small></span></a>)}
      {!tasks.length && <p>Открытых задач пока нет. Укажите действие и срок в чате или надиктуйте их.</p>}
      <div className="dx-shortcuts">
        <button disabled={busy} onClick={()=>compose(taskLead)}><ListPlus/>Поставить задачу</button>
        <button disabled={busy} onClick={voice} aria-label="Надиктовать задачу" title="Надиктовать задачу"><Mic/></button>
      </div>
    </section>
    <section>
      <header><h3>Последние записи</h3><button onClick={()=>go(3)} aria-label="К памяти"><ArrowUpRight/></button></header>
      {notes.slice(0,2).map(r=><button key={r.id} onClick={()=>inspect(r)} className="dx-note">
        <BookOpen/><span><b>{r.title}</b><small>{labels[r.kind as keyof typeof labels] || "Запись"} · {new Date(r.createdAt).toLocaleDateString("ru-RU",{timeZone:"Europe/Moscow",day:"numeric",month:"long"})}</small></span>
      </button>)}
      {!notes.length && <button className="dx-note" onClick={()=>compose("Запомни, что ")} disabled={busy}><Target/><span>Записать решение<small>Текст можно проверить до сохранения</small></span></button>}
    </section>
    <section>
      <header><h3>Агенты</h3><button onClick={()=>show("agents")} disabled={busy} aria-label="Посмотреть агентов"><ChevronRight/></button></header>
      {AGENT_MODES.filter(k=>k!=="assistant").map(k=>{
        const Icon=icons[k];
        return <button key={k} className="dx-note" data-agent={k} disabled={busy} aria-pressed={mode===k}
          onClick={()=>pick(k)}><span className="dx-symbol"><Icon/></span><span><b>{AGENTS[k].label}</b><small>{AGENTS[k].description}</small></span></button>;
      })}
    </section>
  </aside>;
});
