"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { BookOpen, CalendarDays, CircleCheck, CornerUpLeft, Eye, Lightbulb, ListChecks, MessageSquare, RefreshCw, Sparkles } from "lucide-react";
import { type Observed } from "@/lib/director/observe";
import { labels, materialKinds, shortDate, type Kind } from "@/lib/director/types";
import { Modal } from "./panels";
import "./director.css";
import "./observer.css";

const tabs = [["Чат", MessageSquare], ["Задачи", ListChecks], ["План", CalendarDays], ["Материалы", BookOpen], ["Память", Lightbulb]] as const;
const time = (s: string) => new Date(s).toLocaleString("ru-RU", {
  timeZone: "Europe/Moscow", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
});
async function load<T>(query: Record<string, string>): Promise<T> {
  const r = await fetch("/api/director/observe?" + new URLSearchParams(query), { cache: "no-store" });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Нет связи с сервером.");
  return data;
}

/** Another manager's cabinet, for viewing. It has no input field and calls only the GET endpoint. */
export function Observer({ owners, today }: { owners: { id: string; name: string }[]; today: string }) {
  const [owner, setOwner] = useState(owners[0].id);
  const [chat, setChat] = useState("");
  const [view, setView] = useState<Observed>();
  const [error, setError] = useState("");
  const [tab, setTab] = useState(0);
  const [record, setRecord] = useState<Observed["records"][number]>();
  const latest = useRef(0);
  const bottom = useRef<HTMLDivElement>(null);
  const refresh = useCallback(async () => {
    const n = ++latest.current;
    try {
      const next = await load<Observed>({ owner, ...(chat ? { chat } : {}) });
      if (n !== latest.current) return;
      setView(next);
      setError("");
    } catch (e) {
      if (n === latest.current) setError(e instanceof Error ? e.message : "Нет связи с сервером.");
    }
  }, [owner, chat]);
  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 20000);
    const requests = latest;
    return () => { requests.current++; clearTimeout(first); clearInterval(timer); };
  }, [refresh]);
  useEffect(() => { if (tab === 0) bottom.current?.scrollIntoView({ block: "nearest" }); }, [view?.chatId, view?.turns.length, tab]);
  const name = owners.find((o) => o.id === owner)?.name ?? "";
  const project = (id: string | null) => view?.projects.find((p) => p.id === id)?.name ?? "Общий чат";
  const person = (id: string | null) => view?.people.find((p) => p.id === id)?.name ?? "Без исполнителя";
  const tasks = view?.tasks.filter((t) => t.projectId || t.assignee === owner || t.reviewer === owner) ?? [];
  const row = (t: Observed["tasks"][number]) => (
    <article key={t.id}>
      <small>{t.projectId ? project(t.projectId) : "Без проекта"} · {person(t.assignee)}</small>
      <h3>{t.title}</h3>
      <p className={t.overdue ? "dh-warn" : ""}>
        {t.status === "review" ? "На проверке · " : t.overdue ? "Просрочено · " : ""}{shortDate(t.date)} {t.time}
      </p>
    </article>
  );
  const plan = [
    ["Просрочено", tasks.filter((t) => t.assignee === owner && t.overdue && t.status === "open")],
    ["Сегодня", tasks.filter((t) => t.assignee === owner && t.date === today && !t.overdue && t.status === "open")],
    ["На проверке", tasks.filter((t) => t.reviewer === owner && t.status === "review")],
  ] as const;
  const records = view?.records.filter((r) => materialKinds.includes(r.kind) === (tab === 3) && r.status !== "replaced") ?? [];
  return (
    <section className="dh dh-root dh-observer">
      <div className="dh-watch">
        <Eye />
        <p><b>Кабинет: {name}</b><span>Только просмотр</span></p>
        <button aria-label="Обновить" title="Обновить" onClick={() => void refresh()}><RefreshCw /></button>
        <Link href="/m"><CornerUpLeft />В свой кабинет</Link>
      </div>
      {owners.length > 1 && (
        <label className="dh-watch-pick">Чей кабинет
          <select value={owner} onChange={(e) => { setOwner(e.target.value); setChat(""); setView(undefined); }}>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
      )}
      <div className="dh-tabs">
        {tabs.map(([label, Icon], n) => (
          <button key={label} aria-pressed={tab === n} onClick={() => setTab(n)}><Icon />{label}</button>
        ))}
      </div>
      {error && <div className="dh-error" role="alert">{error}<button onClick={() => void refresh()}>Повторить</button></div>}
      <div className="dh-main" data-tab="view">
        <div className="dh-center">
          {!view ? <p className="dh-pane" role="status">{error ? "" : "Открываю кабинет…"}</p> : tab === 0 ? (
            <div className="dh-feed">
              {view.chats.length > 0 && (
                <select aria-label="Беседа" value={view.chatId ?? ""} onChange={(e) => setChat(e.target.value)}>
                  {view.chats.map((c) => <option key={c.id} value={c.id}>{project(c.projectId)} · {c.name}</option>)}
                </select>
              )}
              {!view.turns.length && <p>В этой беседе пока нет сообщений.</p>}
              {view.turns.map((t) => (
                <div className="dh-turn" key={t.id}>
                  {t.query && <div className="dh-you"><p>{t.query}</p></div>}
                  <div className="dh-reply">
                    <header><span className="dh-mark"><Sparkles /></span><b>Рюрик</b><time>{time(t.createdAt)}</time></header>
                    <p>{t.answer}</p>
                    {view.results.filter((r) => r.turnId === t.id).map((r) => (
                      <div className="dh-result" key={r.id}><CircleCheck />{r.title}</div>
                    ))}
                  </div>
                </div>
              ))}
              {view.drafts.length > 0 && (
                <div className="dh-watch-drafts">
                  <h3>Ждут подтверждения · {view.drafts.length}</h3>
                  {view.drafts.map((d) => <p key={d.id}>{d.n}. {d.title}</p>)}
                </div>
              )}
              <div ref={bottom} />
            </div>
          ) : tab === 1 ? (
            <section className="dh-pane"><h2>Задачи · {tasks.length}</h2>{tasks.map(row)}{!tasks.length && <p>Открытых задач нет.</p>}</section>
          ) : tab === 2 ? (
            <section className="dh-pane">
              {plan.map(([title, rows]) => (
                <section key={title}><h3>{title} · {rows.length}</h3>{rows.map(row)}{!rows.length && <p>Пусто.</p>}</section>
              ))}
            </section>
          ) : (
            <section className="dh-pane">
              <h2>{tab === 3 ? "Материалы" : "Память"} · {records.length}</h2>
              {records.map((r) => (
                <article key={r.id}>
                  <small>{project(r.projectId)} · {tab === 3 ? r.folder || "Без папки" : labels[r.kind as Kind]} · {time(r.createdAt)}</small>
                  <h3>{r.title}</h3>
                  {r.body && <p>{r.body}</p>}
                  <button onClick={() => setRecord(r)}>Открыть текст</button>
                </article>
              ))}
              {!records.length && <p>Записей пока нет.</p>}
            </section>
          )}
        </div>
      </div>
      {record && <RecordText key={record.id} owner={owner} record={record} close={() => setRecord(undefined)} />}
    </section>
  );
}
function RecordText({ owner, record, close }: { owner: string; record: Observed["records"][number]; close: () => void }) {
  const [text, setText] = useState("Загружаю…");
  useEffect(() => {
    let mounted = true;
    load<{ body: string }>({ owner, record: record.id })
      .then((d) => { if (mounted) setText(d.body || record.link || "Текста нет."); })
      .catch((e: Error) => { if (mounted) setText(e.message); });
    return () => { mounted = false; };
  }, [owner, record]);
  return <Modal title={record.title} close={close}><div className="dh-source">{text}</div></Modal>;
}
