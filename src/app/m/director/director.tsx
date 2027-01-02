"use client";
import { authClient } from "@/lib/auth/client";
import { operationId } from "@/lib/director/id";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  AudioLines,
  BookOpen,
  CalendarDays,
  ChevronDown,
  Check,
  CircleCheck,
  FolderOpen,
  History,
  Lightbulb,
  ListChecks,
  ListPlus,
  UserRoundCheck,
  MessageSquare,
  MessagesSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Square,
  Radio,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Daily, Overview, Sidebar, Services } from "./workspace";
import { Activity } from "./activity";
import { ReviewAccess } from "./review-access";
import { ProjectReview } from "./project-review";
import { type Plan } from "@/app/(app)/day/dialog";
import { dayKey } from "@/app/m/dates";
import { type Card, type Entry, type Source, type Turn, labels, shortDate, writable } from "@/lib/director/types";
import { AGENTS, type AgentMode } from "@/lib/director/agents";
import { parse } from "@/lib/director/plan";
import { projectForName, projectIntent } from "@/lib/director/project-intent";
import { quickReply } from "@/lib/director/quick-reply";
import {
  Composer,
  Editor,
  Modal,
  ProjectForm,
  Review,
  MaterialForm,
  SourceBox,
  LibraryPane,
  type Ready,
  projectName,
  taskLink,
} from "./panels";
import { taskLead, useChat } from "./use-chat";
import { taskHint, taskRoute } from "@/lib/director/task-dialog";
import { TaskFromReply } from "./task-from-reply";
import { TaskBoard } from "./task-board";
import { AgentControl, AgentPicker, ConversationList, ProjectPicker, ProjectSummary } from "./project-tools";
import "./director.css";
import "./studio.css";
import "./project-tools.css";
import "./coordinator.css";
const Topics = dynamic(() => import("./topics").then((m) => m.Topics), {
  loading: () => <div className="dh-activity" role="status">Открываю поиск…</div>,
});
const Transcript = dynamic(() => import("./transcript").then((m) => m.Transcript), {
  loading: () => <div className="dh-activity" role="status">Открываю расшифровку…</div>,
});
const tabs = [
  ["Чат", MessageSquare],
  ["Задачи", ListChecks],
  ["Материалы", BookOpen],
  ["Память", Lightbulb],
] as const;
const notices: Record<string, string> = {
  queued: "Уведомление в очереди",
  sent: "Уведомление добавлено в Рюрик",
  read: "Уведомление прочитано",
  failed: "Не удалось уведомить",
};
const date = (s: string) =>
  new Date(s).toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
function ReplyText({ text }: { text: string }) {
  const lines = text.split("\n"),
    from = lines.indexOf("Позиция · А · Б"),
    to = lines.findIndex((s, n) => n > from && s.startsWith("Итого · "));
  if (from < 0 || to <= from) return <p>{text}</p>;
  return (
    <>
      <p>{lines.slice(0, from).join("\n")}</p>
      <table aria-label="Сравнение смет в рублях">
        <thead>
          <tr>
            <th>Позиция</th>
            <th>Смета А</th>
            <th>Смета Б</th>
          </tr>
        </thead>
        <tbody>
          {lines.slice(from + 1, to + 1).map((s, k) => {
            const a = s.split(" · ");
            return (
              <tr key={k}>
                <th scope="row">{a.slice(0, -2).join(" · ")}</th>
                <td>{a.at(-2)}</td>
                <td>{a.at(-1)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="dh-assumption">{lines.slice(to + 1).join("\n")}</p>
    </>
  );
}
type HistoryActions = Pick<Ready, "view" | "write" | "change" | "canSpeak" | "playing" | "phase" | "stopSound" | "speak" | "busy" | "freshTurn"> & {
  suggestProject: (name: string) => void;
  editRecord: (id: string) => void;
};
function ChatRecord({ h, item }: { h: HistoryActions; item: Card }) {
  const v = h.view;
  const here = v.projects.find(p => p.id === v.projectId && writable(p, v.me));
  const elsewhere = !!here && !item.personal && item.projectId !== here.id;
  const destination = item.personal ? "Личное" : projectName(v, item.projectId);
  const needsEdit = item.missing.length > 0;
  const task = item.kind === "task";
  const assignee = item.assignee === v.me ? "Мне" : v.people.find(person => person.id === item.assignee)?.name;
  const action = item.choice === "update" ? "Изменить задачу" : item.assignee === v.me ? "Создать задачу" : "Поручить задачу";
  return (
    <section className={task ? "dh-chat-record dx-task-card" : "dh-chat-record"} aria-label={(task ? "Задача № " : "Запись № ") + item.n}>
      <div>{task ? <ListChecks aria-hidden/> : <BookOpen aria-hidden />}{labels[item.kind]} · {destination}</div>
      <strong>{item.title}</strong>
      {task && <p><CalendarDays aria-hidden/> {shortDate(item.date)} {item.time} · {assignee || "Выберите исполнителя"}</p>}
      {task ? <small className="dc-direction" data-incomplete={needsEdit}>
        <UserRoundCheck aria-hidden/>{needsEdit ? taskHint(item, v.items.length > 1) : taskRoute(item,v.me)}
      </small> : needsEdit && <small>Нужно уточнить — {item.missing.join(", ")}. Проверьте текст и место сохранения.</small>}
      {elsewhere && <small>Сейчас открыт другой проект. Проверьте, где сохранить запись.</small>}
      <div className="dh-record-actions">
        {!needsEdit && (
          <button type="button" className="dh-primary" disabled={h.busy}
            onClick={() => h.change({ op: "confirm", ids: [item.id] })}>
            <Check aria-hidden />{task ? action : elsewhere ? "Сохранить в «" + destination + "»" : "Подтвердить запись"}
          </button>
        )}
        {elsewhere && (
          <button type="button" disabled={h.busy}
            onClick={() => h.change({ op: "edit", id: item.id, patch: { projectId: here.id } })}>
            Перенести в «{here.name}»
          </button>
        )}
        <button type="button" className={needsEdit ? "dh-primary" : undefined} disabled={h.busy}
          onClick={() => h.editRecord(item.id)}>
          <Pencil aria-hidden />{needsEdit ? task ? "Уточнить задачу" : "Уточнить запись" : "Изменить"}
        </button>
        <button type="button" disabled={h.busy} onClick={() => h.change({ op: "dismiss", ids: [item.id] })}>
          Убрать
        </button>
      </div>
    </section>
  );
}
function Bubble({ h, t, next, show }: { h: HistoryActions; t: Turn; next?: Turn; show: (entry: Entry, line?: number) => void }) {
  const v = h.view;
  const results = v.results.filter((r) => r.turnId === t.id);
  const pending = v.items.filter(item => item.source === t.id);
  const record = pending.length === 1 && !pending[0].similar && !["work", "forget", "replace"].includes(pending[0].kind)
    ? pending[0] : undefined;
  const promptOnly = t.answer.startsWith("Подготовил разбор.") && !t.answer.includes("\n");
  const savedRecord = !pending.length && promptOnly && v.results.find(r => r.sourceId === t.id && r.recordId);
  const savedTask = !pending.length && promptOnly && v.results.find(r => r.sourceId === t.id && r.taskId);
  const projectReceipt = results.find((r) => r.action === "project");
  const receiptOnly = t.query === "Подтверждаю выбранные пункты" && results.length > 0;
  const followedByReceipt = promptOnly && !pending.length && !results.length && !t.sources.length &&
    next?.query === "Подтверждаю выбранные пункты" &&
    v.results.some(r => r.sourceId === t.id && r.turnId === next.id);
  // An old conversation may contain a decision instead of a project. Offer
  // the existing form in that case, never replay a command while rendering.
  const intent = useMemo(() => projectIntent(t.query), [t.query]);
  const target = projectReceipt ? v.projects.find((p) => p.id === projectReceipt.projectId)
    : intent?.name ? projectForName(v.projects, intent.name, v.me) : undefined;
  const [save, setSave] = useState(false);
  const [draftTask, setDraftTask] = useState(false);
  function source(s: Source, n: number) {
    if (s.projectName) return null;
    const m = v.records.find((r) => r.id === s.id),
      task = v.tasks.find((t) => t.id === s.id);
    return m ? (
      <button key={n} onClick={() => show(m, s.line)}>
        <BookOpen />
        {s.label}
      </button>
    ) : task ? (
      <a key={n} href={taskLink(v, task)}>
        {s.label}
      </a>
    ) : null;
  }
  return (
    <div id={"turn-" + t.id} className="dh-turn" data-confirmed={followedByReceipt || undefined} data-fresh={h.freshTurn === t.id || undefined}>
      {t.query && !receiptOnly && (
        <div className="dh-you">
          <p>{t.query}</p>
          <button
            title="Вернуть в поле для исправления"
            onClick={() => {
              h.write(t.query, true);
              document.getElementById("director-input")?.focus();
            }}
          >
            Исправить текст
          </button>
        </div>
      )}
      {!followedByReceipt && <div className="dh-reply">
        <header>
          <span className="dh-mark">
            <Sparkles />
          </span>
          <b>Рюрик</b>
          <time>{date(t.createdAt)}</time>
        </header>
        {promptOnly && !pending.length ? (
          <p className="dh-record-done"><CircleCheck aria-hidden />
            {savedRecord ? "Запись сохранена в памяти" + (savedRecord.projectId ? " · " + projectName(v, savedRecord.projectId) : "") :
              savedTask ? "Задача сохранена · " + projectName(v, savedTask.projectId) : "Разбор завершён"}
          </p>
        ) : !(record && promptOnly) && <ReplyText text={t.answer} />}
        {record && <ChatRecord h={h} item={record} />}
        {target ? (
          <button className="dh-open-project" disabled={h.busy}
            onClick={() => h.change({ op: "open", projectId: target.id })}>
            <FolderOpen aria-hidden />
            <span>Открыть проект «{target.name}»{target.archived ? " · Архив" : ""}</span>
          </button>
        ) : intent && !projectReceipt && (
          <button className="dh-open-project" disabled={h.busy} onClick={() => h.suggestProject(intent.name)}>
            <Plus aria-hidden />
            <span>{intent.name ? `Создать проект «${intent.name}»` : "Указать название проекта"}</span>
          </button>
        )}
        <div className="dh-actions">{t.sources.map(source)}</div>
        {results.filter((r) => r.action !== "project").map((r) => {
          const task = v.tasks.find((t) => t.id === r.taskId),
            record = v.records.find((m) => m.id === r.recordId);
          return (
            <div className="dh-result" key={r.id}>
              <CircleCheck />
              {task ? (
                <a href={taskLink(v, task)}>{r.title}</a>
              ) : record ? (
                <button onClick={() => show(record)}>{r.title}</button>
              ) : (
                r.title
              )}
              {task && <span className="dc-receipt">{task.assignee === v.me ? "Мои задачи" :
                "Я поручил · " + (v.people.find(p => p.id === task.assignee)?.name || "Исполнитель в CRM")}</span>}
              {r.notice !== "none" && <span>{notices[r.notice]}</span>}
              {["failed", "queued"].includes(r.notice) && (
                <button disabled={h.busy} onClick={() => h.change({ op: "retry", id: r.id })}>Повторить уведомление</button>
              )}
              {r.automatic && (
                <button
                  disabled={h.busy}
                  onClick={() =>
                    confirm("Удалить автоматически созданную задачу?") && h.change({ op: "undo", id: r.id })
                  }
                >
                  Отменить
                </button>
              )}
            </div>
          );
        })}
        <div className="dh-actions">
          {h.canSpeak && (h.playing||h.phase==="speaking" ?
            <button onClick={h.stopSound} title="Остановить звук" aria-label="Остановить звук"><Square /></button> :
            <button title="Прочитать вслух" aria-label="Прочитать вслух" onClick={() => h.speak(t.answer)}><Volume2 /></button>)}
          {!results.length && !pending.length && !promptOnly && t.query && t.answer &&
            !t.answer.startsWith("Источник изменился") && t.sources.every(s=>s.projectId===v.projectId) &&
            <button type="button" className="dc-action" disabled={h.busy || h.phase!=="off"} onClick={()=>setDraftTask(true)}>
              <ListPlus aria-hidden/>В задачу
            </button>}
          {!results.length && !promptOnly && !record && <button onClick={() => setSave(!save)}>В материалы</button>}
        </div>
        {draftTask && <TaskFromReply h={h} turn={t} close={()=>setDraftTask(false)} />}
        {save && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const task = String(new FormData(e.currentTarget).get("task") || "") || undefined;
              if (await h.change({ op: "save", id: t.id, task })) setSave(false);
            }}
          >
            <select name="task" aria-label="Связать с задачей">
              <option value="">Без задачи</option>
              {v.tasks
                .filter((task) => task.projectId === v.projectId && !task.personal)
                .map((task) => (
                  <option key={task.id} value={task.id}>
                    {task.title}
                  </option>
                ))}
            </select>
            <button disabled={h.busy} className="dh-primary">Сохранить в «{projectName(v, v.projectId)}»</button>
          </form>
        )}
      </div>}
    </div>
  );
}
// Typing in the composer should not rebuild every past message and source list.
const Messages = memo(function Messages({ h, show }: {
  h: HistoryActions;
  show: (entry: Entry, line?: number) => void;
}) {
  return h.view.turns.map((t, i, turns) => <Bubble h={h} t={t} next={turns[i+1]} key={t.id} show={show} />);
}, (before, after) => {
  // Only a draft acknowledgement reuses the turn array. It changes the revision
  // and composer text only. Full responses always arrive as a new JSON view.
  const a = before.h, b = after.h;
  return before.show === after.show && a.view.turns === b.view.turns &&
    a.phase === b.phase && a.busy === b.busy && a.playing === b.playing &&
    a.freshTurn === b.freshTurn && a.canSpeak === b.canSpeak && a.speak === b.speak &&
    a.write === b.write && a.change === b.change && a.stopSound === b.stopSound &&
    a.editRecord === b.editRecord && a.suggestProject === b.suggestProject;
});

export function Director({ plan, voiceReady }: { plan: Plan; voiceReady: boolean }) {
  const controller = useChat(false,voiceReady),
    v = controller.view;
  const [tab, setTab] = useState(0),
    [popup, setPopup] = useState(""),
    [focus, setFocus] = useState<{ entry: Entry; line?: number }>();
  const bottom = useRef<HTMLDivElement>(null);
  const [targetTurn,setTargetTurn]=useState<string>();
  const [recordId, editRecord] = useState<string>();
  const editing = v?.items.find(i => i.id === recordId);
  const show = useCallback((entry: Entry, line?: number) => setFocus({ entry, line }), []);
  const suggestProject = useCallback((name: string) => setPopup("suggest-" + name), []);
  const { write, change, canSpeak, playing, phase, stopSound, speak, busy, outgoing, freshTurn } = controller;
  const history = useMemo(() => v && ({
    view: v, write, change, canSpeak, playing, phase, stopSound, speak, busy, freshTurn, suggestProject, editRecord,
  }), [v, write, change, canSpeak, playing, phase, stopSound, speak, busy, freshTurn, suggestProject]);
  const deferred = useDeferredValue(controller.text);
  const preview = useMemo(() =>
    v && deferred.trim() && deferred.length <= 80000 &&
    (controller.doc || (!projectIntent(deferred) && !quickReply(deferred, v, new Date())))
      ? parse(deferred, v, v.items, v.counter, "preview", new Date(), controller.agent)
          .items.filter((i) => i.source === "preview")
          .slice(0, 200)
      : [], [deferred, v, controller.doc, controller.agent]);
  useEffect(()=>{
    if(!v)return;
    const key=(e:KeyboardEvent)=>{
      if(e.key.toLowerCase()==="k"&&(e.ctrlKey||e.metaKey)&&!document.querySelector("dialog[open]")){
        e.preventDefault();setPopup("search");
      }
    };
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[v]);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (outgoing || freshTurn || (!q.has("source") && !q.has("task"))) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [v?.turns.length, v?.chatId, tab, outgoing, freshTurn]);
  useEffect(()=>{
    if(!targetTurn || tab!==0 || !v?.turns.some(t=>t.id===targetTurn))return;
    const el=document.getElementById("turn-"+targetTurn);
    el?.scrollIntoView({block:"center"});
    el?.setAttribute("data-match","true");
    const timer=setTimeout(()=>{el?.removeAttribute("data-match");setTargetTurn(undefined)},3500);
    return ()=>{clearTimeout(timer);el?.removeAttribute("data-match")};
  },[targetTurn,tab,v?.turns]);
  useEffect(() => {
    if (!v) return;
    const q = new URLSearchParams(location.search);
    const entry = v.records.find((m) => m.id === q.get("record"));
    if (entry) {
      const timer = setTimeout(() => {
        setFocus({ entry });
        q.delete("record");
        window.history.replaceState(window.history.state, "", location.pathname + (q.size ? "?" + q : ""));
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [v]);
  if (!v || !history)
    return (
      <section className="dh dh-loading">
        {controller.error ? (
          <div className="dh-error" role="alert">
            <p>{controller.error}</p>
            <button onClick={controller.retry}>Повторить</button>
            <a href="/m">Общий чат</a>
          </div>
        ) : <Activity pending="open" />}
      </section>
    );
  const h: Ready = { ...controller, view: v };
  const p = v.projects.find((p) => p.id === v.projectId);
  const close = () => setPopup("");
  const transcribe=()=>{h.stop();setPopup("transcript")};
  const project = (id: string | null) => {
    void h.change({ op: "open", projectId: id });
    setTab(0);
    close();
  };
  const prompt = (text: string) => {
    setTab(0);
    if (text) void h.change({ op: "say", text, voice: true });
    else document.getElementById("director-input")?.focus();
  };
  const refresh = () => h.change({ op: "open", chatId: v.chatId });
  const today=dayKey(new Date());
  const modelState=h.services?.model?"ИИ подключён":h.checking?"Проверка…":"Команды";
  const setSection=(n:number)=>{if(n!==tab)h.stop();setTab(n)};
  const day=plan.today===today?plan.today:today;
  const compose = (value: string) => {
    if (busy) return;
    setSection(0);
    if (value && !h.text.trim() && !h.doc) {
      if (value === taskLead && h.agent !== "coordinator") h.selectAgent("assistant");
      h.write(value);
    }
    requestAnimationFrame(() => {
      const el = document.getElementById("director-input") as HTMLTextAreaElement | null;
      el?.focus({ preventScroll: true });
      if (el) el.setSelectionRange(el.value.length, el.value.length);
    });
  };
  const voice = () => {
    if (h.text.trim() || h.doc) { compose(""); return; }
    if (!h.canListen) { setPopup("status"); return; }
    if (busy || h.phase !== "off") return;
    setSection(0);
    h.selectAgent("coordinator");
    void h.toggle(false, true);
  };
  const pick = (mode: AgentMode) => {
    h.selectAgent(mode);
    compose("");
  };
  const count = v.tasks.filter(t => p ? t.projectId === p.id : t.assignee === v.me || t.reviewer === v.me).length;
  if (popup === "review-preview")
    return <div className="dr-preview"><ProjectReview onBack={() => setPopup("history")} /></div>;
  return (
    <section className="dh dh-root" data-portable={h.services?.standalone}>
      <Sidebar h={h} show={setPopup} select={project} chat={()=>setTab(0)} transcribe={transcribe}/>
      <header className="dh-top">
        <button className="dh-project" onClick={() => setPopup("projects")} aria-label={p?.name || "Общий чат"} title="Выбрать проект">
          <span>{p?.name || "Общий чат"}<small>{p ? p.archived ? "Архив" : "Проект" : "Все проекты"} · Задачи {count}</small></span>
          <ChevronDown />
        </button>
        <button className="dh-status" aria-label={"ИИ и голос · "+modelState} data-on={!!h.services?.model} onClick={()=>setPopup("status")} title="Состояние ИИ и голоса">
          <Radio/><span>{modelState}</span>
        </button>
        <button title="Поиск по темам (Ctrl+K)" aria-label="Поиск" onClick={() => setPopup("search")}>
          <Search />
        </button>
        <button className="dh-new" aria-label="Новый проект" title="Новый проект" onClick={() => setPopup("new")}>
          <Plus />
          <span>Новый проект</span>
        </button>
        <button title="История и настройки" aria-label="История и настройки" onClick={() => setPopup("history")}>
          <History />
        </button>
        <button aria-label="Обновить состояние" title="Обновить состояние" disabled={busy} onClick={refresh}>
          <RefreshCw className={h.pending === "open" ? "dh-spin" : undefined} />
        </button>
      </header>
      <div className="dh-tabs">
        {tabs.map(([name, Icon], n) => (
          <button key={n} aria-pressed={tab === n} onClick={() => setSection(n)}>
            <Icon />
            {name}
          </button>
        ))}
        <button title="План на сегодня" aria-label="План дня" onClick={() => setPopup("day")}>
          <CalendarDays />
          <span>План дня</span>
        </button>
      </div>
      {!h.online&&<div className="dh-error" role="status">Нет сети. Проверьте соединение перед отправкой.</div>}
      {(!h.error || h.pending === "say") && <Activity pending={h.pending} saved={h.saved} savingDraft={h.savingDraft}
        stopping={h.stopping} stopped={h.stopped} agent={h.agent}
        projectCommand={!!outgoing && !h.doc && !!projectIntent(outgoing)} />}
      {h.error && (
        <div className="dh-error" role="alert">
          <span>{h.error}</span>
          {h.canRetry && <button disabled={busy} onClick={h.retry}>Повторить</button>}
          <button disabled={busy} onClick={refresh}>Обновить</button>
          <button onClick={h.dismissError}>Закрыть</button>
        </div>
      )}
      <div className="dh-main" data-tab={tab} data-review={v.items.length>0 || !!h.text && preview.length>0}>
        <div className="dh-center">
          {tab === 0 ? (
            <>
              <div className="dh-feed">
                <header>
                  <button title="Выбрать беседу" onClick={() => setPopup("history")}>
                    <MessagesSquare />
                    <span>{v.chats.find((x) => x.id === v.chatId)?.name}</span>
                    <ChevronDown />
                  </button>
                  <button disabled={busy} onClick={() => h.change({ op: "new", id: operationId(), projectId: v.projectId })}>
                    <Plus />
                    Новый чат
                  </button>
                </header>
                {!v.turns.length && !outgoing && <Overview h={h} today={day} show={setPopup} ask={prompt} openTasks={()=>setSection(1)} compose={compose} voice={voice} />}
                <Messages h={history} show={show} />
                {outgoing && <div className="dh-turn" data-pending="true" aria-busy="true">
                  <div className="dh-you"><p>{outgoing}</p></div>
                </div>}
                <div ref={bottom} />
              </div>
              <div className="dh-bottom">
                {h.talk && <div className="dc-live" data-listening={h.phase==="talking" || h.phase==="listening"}>
                  <span className="dc-wave" aria-hidden>{[8,14,20,11,17,9,13].map((n,i)=><i key={i} style={{height:n,animationDelay:(-i*.16)+"s"}}/>)}</span>
                  <span>{h.spokenCards.length ? <><b>К подтверждению · {h.spokenCards.map(i=>"№ "+i.n).join(", ")}</b>
                    <small>Скажите «Подтверждаю» или уточните детали</small></> :
                    <><b>{AGENTS[h.agent].label} · {h.status}</b><small>Поручение можно уточнить в разговоре</small></>}</span>
                </div>}
                {h.agent==="coordinator" && !h.text && !h.doc && !busy && h.phase==="off" &&
                  <div className="dc-tools" aria-label="Быстрые команды координатора">
                    <button onClick={()=>compose("Поручи ")}><UserRoundCheck/>Поручить</button>
                    <button onClick={()=>compose("Поставь мне задачу ")}><ListPlus/>Себе</button>
                    <button onClick={()=>compose(AGENTS.coordinator.prompt)}><ListChecks/>На контроле</button>
                  </div>}
                {h.agent!=="assistant" && h.agent!=="coordinator" && !h.text && !busy && h.phase==="off" &&
                  <button className="dx-suggestion" onClick={()=>compose(AGENTS[h.agent].prompt)}><Sparkles/>{AGENTS[h.agent].prompt}</button>}
                <div className="dh-options">
                  <AgentControl h={h} show={setPopup} compose={compose} />
                  {h.services?.standalone && <button className="dh-standalone" onClick={()=>setPopup("status")} title="У этой копии своя база">Автономная база</button>}
                  {h.canSpeak && <button className="dx-audio" onClick={h.flip} aria-pressed={h.audio} aria-label={h.audio ? "Текст и голос" : "Только текст"} title={h.audio ? "Выключить озвучку" : "Озвучивать ответы"}>
                    {h.audio ? <Volume2 /> : <VolumeX />}
                    <span>{h.audio ? "Текст и голос" : "Только текст"}</span>
                  </button>}
                  {v.automatic && <button className="dh-preferences" onClick={() => setPopup("history")} title="Свои задачи создаются сразу">Авто</button>}
                </div>
                <Composer h={h} settings={()=>setPopup("status")} add={() => setPopup("material")} />
              </div>
            </>
          ) : tab === 1 ? (
            <TaskBoard key={v.projectId || "general"} h={h} compose={compose} voice={voice} />
          ) : (
            <LibraryPane
              key={tab}
              h={h}
              materials={tab === 2}
              transcribe={transcribe}
              topics={()=>setPopup("search")}
              add={() => setPopup("material")}
              show={show}
              back={() => setTab(0)}
            />
          )}
        </div>
        {tab === 0 && <Review h={h} preview={h.text ? preview : []} />}
        {tab===0 && !v.items.length && !(h.text && preview.length) &&
          <ProjectSummary view={v} today={day} busy={busy || h.phase!=="off"} show={setPopup} go={setSection}
            inspect={show} compose={compose} voice={voice} mode={h.agent} pick={pick} />}
      </div>
      {editing && <Editor key={editing.id} h={h} i={editing} close={() => editRecord(undefined)} />}
      {popup === "projects" && <ProjectPicker h={h} select={project} show={setPopup} close={close} />}
      {popup === "agents" && <AgentPicker h={h} compose={compose} close={close} />}
      {(popup === "new" || popup.startsWith("edit-") || popup.startsWith("suggest-")) && (
        <ProjectForm
          h={h}
          initialName={popup.startsWith("suggest-") ? popup.slice(8) : undefined}
          p={v.projects.find((a) => "edit-" + a.id === popup)}
          close={() => {
            close();
            setTab(0);
          }}
        />
      )}
      {popup === "material" && (
        <MaterialForm
          h={h}
          close={() => {
            close();
            setTab(2);
          }}
        />
      )}
      {popup === "history" && (
        <Modal title="Беседы и настройки" close={close}>
          {v.tasksOnly && <ReviewAccess view={v} preview={() => setPopup("review-preview")} />}
          <button onClick={transcribe}><AudioLines/>Расшифровать встречу</button>
          <button onClick={()=>setPopup("search")}><Search/>Поиск по темам</button>
          {v.tasksOnly && <button onClick={async()=>{h.stop();const result=await authClient.signOut();if(!result.error)window.location.replace("/login");else h.setError("Не удалось выйти. Попробуйте ещё раз.");}}>Выйти из кабинета</button>}
          <button
            onClick={() => {
              close();
              prompt("Где мы остановились?");
            }}
          >
            Продолжить с последнего решения
          </button>
          <ConversationList h={h} open={chatId => {
            close();
            setTab(0);
            void h.change({ op: "open", chatId });
          }} />
          <label>
            <input
              type="checkbox"
              checked={v.automatic}
              onChange={(e) => h.change({ op: "auto", enabled: e.target.checked })}
            />{" "}
            Создавать мои задачи сразу
          </label>
          <p>Только прямые поручения себе. Делегирование, уведомления и удаление требуют подтверждения.</p>
          <button onClick={()=>setPopup("status")}><Radio/>{v.tasksOnly?"ИИ, голос и Telegram":"ИИ и голос"} · {modelState}</button>
          <button
            onClick={() => {
              if (confirm("Очистить сообщения и черновики этой беседы? Память, задачи и материалы останутся.")) {
                void h.change({ op: "clear" });
                close();
              }
            }}
          >
            Очистить беседу
          </button>
        </Modal>
      )}
      {popup === "search" && <Topics h={h} close={close} select={show} transcribe={transcribe} chat={id=>{setSection(0);setTargetTurn(id)}}/>}
      {popup === "transcript" && <Transcript h={h} close={close}/>}
      {popup === "status" && <Services h={h} close={close}/>}
      {["day","review","late"].includes(popup) && <Daily h={h} today={day} mode={popup} close={close}/>}
      {focus && <SourceBox entry={focus.entry} line={focus.line} close={() => setFocus(undefined)} />}
    </section>
  );
}
