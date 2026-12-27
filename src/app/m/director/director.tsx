"use client";
import { authClient } from "@/lib/auth/client";
import { operationId } from "@/lib/director/id";
import { useEffect, useRef, useState } from "react";
import {
  Archive,
  BookOpen,
  CalendarDays,
  ChevronDown,
  CircleCheck,
  History,
  Lightbulb,
  ListChecks,
  MessageSquare,
  MessagesSquare,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  Square,
  Radio,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Daily, Overview, Sidebar, Services } from "./workspace";
import { type Plan } from "@/app/(app)/day/dialog";
import { dayKey } from "@/app/m/dates";
import { type Entry, type View, type Source, type Turn, shortDate } from "@/lib/director/types";
import { parse } from "@/lib/director/plan";
import {
  Composer,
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
import { useChat } from "./use-chat";
import "./director.css";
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
function TaskPane({ v }: { v: View }) {
  const [filter, setFilter] = useState(0);
  const [query, setQuery] = useState("");
  const pool=v.tasks.filter(t=>v.projectId ? t.projectId===v.projectId : t.reviewer===v.me);
  const matches=(t:View["tasks"][number], n:number)=>[true,t.assignee===v.me,t.reviewer===v.me,t.overdue,t.status==="review"][n];
  const tasks = pool.filter(t=>matches(t,filter) &&
    [t.title,v.people.find(p=>p.id===t.assignee)?.name,projectName(v,t.projectId)].join(" ").toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(b.status==="review")-Number(a.status==="review") || Number(b.overdue)-Number(a.overdue) || (a.date||"z").localeCompare(b.date||"z"));
  return (
    <section className="dh-pane dh-tasks">
      <header><h2>{v.projectId?"Задачи проекта":"Мои поручения"} · {tasks.length}</h2><a href="/m/tasks">Все задачи</a></header>
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Поиск по задачам" placeholder="Задача, проект или исполнитель"/>
      <div className="dh-actions">
        {["Все", "Мои", "Я поручил", "Просрочены", "На проверке"].map((x, i) => (
          (!v.projectId&&(i===1||i===2))?null:<button key={x} aria-pressed={i === filter} onClick={() => setFilter(i)}>
            {x} · {pool.filter(t=>matches(t,i)).length}
          </button>
        ))}
      </div>
      {tasks.map((t) => (
        <article key={t.id}>
          <small>
            {t.personal ? "Личное" : projectName(v, t.projectId)} · {v.people.find((a) => a.id === t.assignee)?.name}
          </small>
          <h3>
            <a href={taskLink(v, t)}>{t.title}</a>
          </h3>
          <p className={t.overdue ? "dh-warn" : ""}>
            {t.status === "review" ? "На проверке · " : t.overdue ? "Просрочено · " : ""}
            {shortDate(t.date)} {t.time}
          </p>
          {t.source && <a href={"/m?source=" + t.source}>Исходная реплика</a>}
          {v.records
            .filter((r) => r.taskId === t.id)
            .map((r) => (
              <p key={r.id}>
                <a href={"/m?record=" + r.id + "&chat=" + v.chatId}>Материал · {r.title}</a>
              </p>
            ))}
        </article>
      ))}
      {!tasks.length && <p>{query?"По вашему запросу ничего не найдено.":v.projectId?"Добавьте задачу в чате этого проекта.":"Чтобы поручить задачу, напишите в чате имя сотрудника, действие и срок."}</p>}
    </section>
  );
}
function SearchBox({ h, close, select }: { h: Ready; close: () => void; select: (entry: Entry) => void }) {
  const [q, setQ] = useState("");
  const v = h.view;
  const match = (s: string) => s.toLowerCase().includes(q.toLowerCase());
  return (
    <Modal title="Поиск и проекты" close={close}>
      <input
        type="search"
        aria-label="Найти"
        placeholder="Проект, задача, материал или сообщение"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <button
        onClick={() => {
          void h.change({ op: "open", projectId: null });
          close();
        }}
      >
        <MessagesSquare />
        Общий чат
      </button>
      {v.projects
        .filter((p) => match(p.name + " " + p.aliases.join(" ")))
        .map((p) => (
          <button
            key={p.id}
            onClick={() => {
              void h.change({ op: "open", projectId: p.id });
              close();
            }}
          >
            {p.archived ? <Archive /> : <BookOpen />}
            {p.name}
            {p.archived ? " · Архив" : ""}
          </button>
        ))}
      {q && (
        <>
          {v.records
            .filter((m) => m.status !== "replaced" && match(m.title + " " + m.body))
            .slice(0, 30)
            .map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  select(m);
                  close();
                }}
              >
                {projectName(v, m.projectId)} · {m.title}
              </button>
            ))}
          {v.tasks
            .filter((t) => match(t.title))
            .slice(0, 20)
            .map((t) => (
              <a key={t.id} href={taskLink(v, t)}>
                {t.title}
              </a>
            ))}
          {v.turns
            .filter((t) => match(t.query + t.answer))
            .map((t) => (
              <button
                key={t.id}
                onClick={() => {
                  close();
                  document.getElementById("turn-" + t.id)?.scrollIntoView();
                }}
              >
                {t.query.slice(0, 80) || t.answer.slice(0, 80)}
              </button>
            ))}
        </>
      )}
    </Modal>
  );
}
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
function Bubble({ h, t, show }: { h: Ready; t: Turn; show: (entry: Entry, line?: number) => void }) {
  const v = h.view;
  const results = v.results.filter((r) => r.turnId === t.id);
  const [save, setSave] = useState(false);
  function source(s: Source, n: number) {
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
    <div id={"turn-" + t.id} className="dh-turn">
      {t.query && (
        <div className="dh-you">
          <p>{t.query}</p>
          <button
            title="Вернуть в поле для исправления"
            onClick={() => {
              h.write(t.query);
              document.getElementById("director-input")?.focus();
            }}
          >
            Исправить текст
          </button>
        </div>
      )}
      <div className="dh-reply">
        <header>
          <span className="dh-mark">
            <Sparkles />
          </span>
          <b>Рюрик</b>
          <time>{date(t.createdAt)}</time>
        </header>
        <ReplyText text={t.answer} />
        <div className="dh-actions">{t.sources.map(source)}</div>
        {results.map((r) => {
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
              {r.notice !== "none" && <span>{notices[r.notice]}</span>}
              {["failed", "queued"].includes(r.notice) && (
                <button onClick={() => h.change({ op: "retry", id: r.id })}>Повторить уведомление</button>
              )}
              {r.automatic && (
                <button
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
          {!results.length && <button onClick={() => setSave(!save)}>В материалы</button>}
        </div>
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
            <button className="dh-primary">Сохранить в «{projectName(v, v.projectId)}»</button>
          </form>
        )}
      </div>
    </div>
  );
}
export function Director({ plan, voiceReady }: { plan: Plan; voiceReady: boolean }) {
  const controller = useChat(false,voiceReady),
    v = controller.view;
  const [tab, setTab] = useState(0),
    [popup, setPopup] = useState(""),
    [focus, setFocus] = useState<{ entry: Entry; line?: number }>();
  const bottom = useRef<HTMLDivElement>(null);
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
    if (!q.has("source") && !q.has("task")) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [v?.turns.length, v?.chatId, tab]);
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
  if (!v)
    return (
      <section className="dh dh-loading" role="status">
        {controller.error || "Открываю беседу…"}
        {controller.error && (
          <>
            <button onClick={controller.retry}>Повторить</button>
            <a href="/m">Общий чат</a>
          </>
        )}
      </section>
    );
  const h: Ready = { ...controller, view: v };
  const p = v.projects.find((p) => p.id === v.projectId);
  const close = () => setPopup("");
  const show = (entry: Entry, line?: number) => setFocus({ entry, line });
  const project = (id: string | null) => {
    void h.change({ op: "open", projectId: id });
    setTab(0);
    close();
  };
  const preview =
    h.text.trim() && h.text.length <= 80000
      ? parse(h.text, v, v.items, v.counter, "preview", new Date())
          .items.filter((i) => i.source === "preview")
          .slice(0, 200)
      : [];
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
  return (
    <section className="dh dh-root" data-portable={h.services?.standalone}>
      <Sidebar h={h} show={setPopup} select={project} chat={()=>setTab(0)}/>
      <header className="dh-top">
        <button className="dh-project" onClick={() => setPopup("projects")}>
          <span>{p?.name || "Общий чат"}</span>
          <ChevronDown />
        </button>
        <button className="dh-status" aria-label={"ИИ и голос · "+modelState} data-on={!!h.services?.model} onClick={()=>setPopup("status")} title="Состояние ИИ и голоса">
          <Radio/><span>{modelState}</span>
        </button>
        <button title="Поиск" aria-label="Поиск" onClick={() => setPopup("search")}>
          <Search />
        </button>
        <button className="dh-new" aria-label="Новый проект" title="Новый проект" onClick={() => setPopup("new")}>
          <Plus />
          <span>Новый проект</span>
        </button>
        <button title="История и настройки" aria-label="История и настройки" onClick={() => setPopup("history")}>
          <History />
        </button>
        <button aria-label="Обновить состояние" title="Обновить состояние" onClick={refresh}>
          <RefreshCw />
        </button>
      </header>
      <div className="dh-tabs">
        {tabs.map(([name, Icon], n) => (
          <button key={n} aria-pressed={tab === n} onClick={() => setSection(n)}>
            <Icon />
            {n===1?(p?"По проекту":"Поручения"):name}
          </button>
        ))}
        <button title="План на сегодня" aria-label="План дня" onClick={() => setPopup("day")}>
          <CalendarDays />
          <span>План дня</span>
        </button>
      </div>
      {!h.online&&<div className="dh-error" role="status">Нет сети. Локальные команды могут работать на этом компьютере.</div>}
      {h.error && (
        <div className="dh-error" role="alert">
          {h.error}
          <button onClick={h.retry}>Повторить</button>
          <button onClick={refresh}>Обновить</button>
          <button onClick={() => h.setError("")}>Закрыть</button>
        </div>
      )}
      <div className="dh-main" data-tab={tab} data-review={v.items.length>0 || preview.length>0}>
        <div className="dh-center">
          {tab === 0 ? (
            <>
              <div className="dh-feed">
                <header>
                  <button title="Выбрать беседу" onClick={() => setPopup("history")}>
                    <MessagesSquare />
                    {v.chats.find((x) => x.id === v.chatId)?.name.replace(/^(.{30}).+/, "$1…")}
                    <ChevronDown />
                  </button>
                  <button onClick={() => h.change({ op: "new", id: operationId(), projectId: v.projectId })}>
                    <Plus />
                    Новый чат
                  </button>
                </header>
                {!v.turns.length && <Overview h={h} today={day} show={setPopup} ask={prompt} openTasks={()=>setSection(1)}/>}
                {v.turns.map((t) => (
                  <Bubble h={h} t={t} key={t.id} show={show} />
                ))}
                <div ref={bottom} />
              </div>
              <div className="dh-bottom">
                <div className="dh-options">
                  {h.services?.standalone && <button className="dh-standalone" onClick={()=>setPopup("status")} title="У этой копии своя база">Автономная база</button>}
                  {h.canSpeak && <button onClick={h.flip}>
                    {h.audio ? <Volume2 /> : <VolumeX />}
                    {h.audio ? "Текст и голос" : "Только текст"}
                  </button>}
                  <button className="dh-preferences" onClick={() => setPopup("history")}>
                    <Settings2 />{v.automatic ? "Автосоздание" : "Настройки"}
                  </button>
                </div>
                <Composer h={h} settings={()=>setPopup("status")} add={() => setPopup("material")} />
              </div>
            </>
          ) : tab === 1 ? (
            <TaskPane key={v.projectId||"all"} v={v} />
          ) : (
            <LibraryPane
              key={tab}
              h={h}
              materials={tab === 2}
              add={() => setPopup("material")}
              show={show}
              back={() => setTab(0)}
            />
          )}
        </div>
        {tab === 0 && <Review h={h} preview={preview} />}
      </div>
      {popup === "projects" && (
        <Modal title="Проекты" close={close}>
          <button onClick={() => project(null)}>
            <MessagesSquare />
            Общий чат
          </button>
          {v.projects.map((pr) => (
            <div key={pr.id} className="dh-actions">
              <button onClick={() => project(pr.id)}>
                {pr.archived ? <Archive /> : <BookOpen />}
                {pr.name}
                {pr.archived ? " · Архив" : ""}
              </button>
              {pr.createdBy === v.me && (
                <button aria-label={"Настройки " + pr.name} onClick={() => setPopup("edit-" + pr.id)}>
                  <Settings2 />
                </button>
              )}
            </div>
          ))}
          <button onClick={() => setPopup("new")} className="dh-primary">
            <Plus />
            Новый проект
          </button>
        </Modal>
      )}
      {(popup === "new" || popup.startsWith("edit-")) && (
        <ProjectForm
          h={h}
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
          {v.tasksOnly && <button onClick={async()=>{h.stop();const result=await authClient.signOut();if(!result.error)window.location.replace("/login");else h.setError("Не удалось выйти. Попробуйте ещё раз.");}}>Выйти из кабинета</button>}
          <button
            onClick={() => {
              close();
              prompt("Где мы остановились?");
            }}
          >
            Продолжить с последнего решения
          </button>
          {v.chats
            .filter((a) => a.projectId === v.projectId)
            .map((a) => (
              <button
                key={a.id}
                aria-pressed={v.chatId === a.id}
                onClick={() => {
                  close();
                  setTab(0);
                  void h.change({ op: "open", chatId: a.id });
                }}
              >
                {a.name}
              </button>
            ))}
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
      {popup === "search" && <SearchBox h={h} close={close} select={show} />}
      {popup === "status" && <Services h={h} close={close}/>}
      {["day","review","late"].includes(popup) && <Daily h={h} today={day} mode={popup} close={close}/>}
      {focus && <SourceBox entry={focus.entry} line={focus.line} close={() => setFocus(undefined)} />}
    </section>
  );
}
