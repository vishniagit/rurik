import { useMemo, useState } from "react";
import {
  ArrowUpRight, CalendarDays, ChevronRight, CircleAlert, ClipboardCheck,
  FileText, ListChecks, LockKeyhole, MessageSquare, Mic, MicOff, Plus, Search, UserRound,
} from "lucide-react";
import { addDays, dayKey, dayTitle } from "../dates";
import { writable, type Entry, type WorkTask } from "@/lib/director/types";
import { taskLink, type Ready } from "./panels";
import { taskLead } from "./use-chat";
import "./task-board.css";

type Props = { h: Ready; compose: (text: string) => void; voice: () => void };
const groups = [
  ["review", "На проверке"], ["late", "Просрочены"], ["today", "Сегодня"],
  ["tomorrow", "Завтра"], ["later", "Позже"], ["none", "Без срока"],
] as const;
const summaries = [
  ["all", "Всего", ListChecks], ["today", "Сегодня", CalendarDays],
  ["late", "Просрочены", CircleAlert], ["review", "На проверке", ClipboardCheck],
] as const;
const roles = [["all", "Все"], ["mine", "Мои"], ["delegated", "Я поручил"]] as const;
type Summary = typeof summaries[number][0];
type Role = typeof roles[number][0];
const normalize = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е");

function deadline(t: WorkTask, today: string, tomorrow: string) {
  if (!t.date) return "Без срока";
  const date = t.date === today ? "Сегодня" : t.date === tomorrow ? "Завтра" :
    dayTitle(t.date, { day: "numeric", month: "short", year: t.date.slice(0, 4) === today.slice(0, 4) ? undefined : "numeric" });
  return t.time ? date + " · " + t.time : date;
}

export function TaskBoard({ h, compose, voice }: Props) {
  const v = h.view;
  const project = v.projects.find(p => p.id === v.projectId);
  const canCreate = !v.projectId || !!project && writable(project, v.me);
  const draft = !!h.text.trim() || !!h.doc;
  const [query, setQuery] = useState("");
  const [summary, setSummary] = useState<Summary>("all");
  const [role, setRole] = useState<Role>("all");
  const today = dayKey(new Date());
  const { rows, linked } = useMemo(() => {
    const tomorrow = addDays(today, 1);
    const people = new Map(v.people.map(p => [p.id, p.name]));
    const names = new Map(v.projects.map(p => [p.id, p.name]));
    const linked = new Map<string, Entry[]>();
    for (const r of v.records) {
      if (!r.taskId || r.status === "replaced") continue;
      const entries = linked.get(r.taskId) ?? [];
      entries.push(r);
      linked.set(r.taskId, entries);
    }
    const rows = v.tasks.filter(t => v.projectId ? t.projectId === v.projectId :
      t.reviewer === v.me || t.assignee === v.me).map(t => {
      const assignee = t.assignee ? people.get(t.assignee) : undefined;
      const name = t.personal ? "Личное" : names.get(t.projectId ?? "") || "Общие";
      const group = t.status === "review" ? "review" : t.overdue ? "late" :
        t.date === today ? "today" : t.date === tomorrow ? "tomorrow" : t.date ? "later" : "none";
      return {
        t, group, name, due: deadline(t, today, tomorrow),
        by: t.assignee === v.me ? "Я" : assignee || (t.assignee ? "Сотрудник" : "Без исполнителя"),
        text: normalize([t.title, assignee, name].join(" ")),
      };
    }).sort((a, b) => a.t.date.localeCompare(b.t.date) ||
      (a.t.time || "24:00").localeCompare(b.t.time || "24:00"));
    return { rows, linked };
  }, [v.tasks, v.records, v.projects, v.people, v.me, v.projectId, today]);
  const search = normalize(query);
  const matches = rows.filter(r => r.text.includes(search));
  const byRole = (r: typeof rows[number], key: Role) => key === "all" ||
    (key === "mine" ? r.t.assignee === v.me : r.t.reviewer === v.me);
  const bySummary = (r: typeof rows[number], key: Summary) =>
    key === "all" || (key === "late" ? r.t.overdue : key === "today" ? r.t.date === today : r.group === "review");
  const scoped = matches.filter(r => byRole(r, role));
  const timed = matches.filter(r => bySummary(r, summary));
  const shown = scoped.filter(r => bySummary(r, summary));
  const pending = h.busy || h.phase !== "off";
  return (
    <section className="dh-pane dh-tasks dt-board" aria-labelledby="dt-title">
      <header>
        <h2 id="dt-title">{project ? "Задачи проекта" : "Задачи и поручения"}</h2>
        <a href="/m/tasks">Все задачи <ArrowUpRight aria-hidden /></a>
      </header>
      {canCreate ? <>
        <div className="dt-create">
          <button type="button" className="dh-primary" disabled={pending} onClick={() => compose(draft ? "" : taskLead)}>
            {draft ? <><MessageSquare aria-hidden />Открыть черновик</> : <><Plus aria-hidden />Добавить задачу</>}
          </button>
          <button type="button" className="dt-voice" disabled={pending || draft} onClick={voice}>
            {h.canListen ? <><Mic aria-hidden />Задача голосом</> : <><MicOff aria-hidden />Настроить диктовку</>}
          </button>
        </div>
        {draft && <p className="dt-hint">В чате остался черновик. Проверьте его перед новой задачей.</p>}
      </> : <p className="dt-hint"><LockKeyhole aria-hidden />{project?.archived ? "Проект в архиве" : "Проект доступен только для чтения"}</p>}

      {rows.length > 0 && <>
        <div className="dt-stats" role="group" aria-label="Сроки и статус">
          {summaries.map(([key, title, Icon]) => (
            <button type="button" key={key} data-kind={key} aria-pressed={summary === key}
              onClick={() => setSummary(summary === key ? "all" : key)}>
              <Icon aria-hidden /><span>{title}</span><b>{scoped.filter(r => bySummary(r, key)).length}</b>
            </button>
          ))}
        </div>
        <div className="dt-filters">
          <div className="dt-search">
            <Search aria-hidden />
            <input type="search" value={query} onChange={e => setQuery(e.target.value)}
              aria-label="Поиск по задачам" placeholder="Задача, проект или исполнитель" />
          </div>
          <div role="group" aria-label="Исполнитель">
            {roles.map(([key, title]) => (
              <button type="button" key={key} aria-pressed={role === key} onClick={() => setRole(key)}>
                {title} <b>{timed.filter(r => byRole(r, key)).length}</b>
              </button>
            ))}
          </div>
        </div>
        <span className="sr-only" role="status">Найдено задач — {shown.length}</span>
      </>}

      {groups.map(([key, title]) => {
        const items = shown.filter(r => r.group === key);
        if (!items.length) return null;
        return <section className="dt-group" data-kind={key} key={key}>
          <h3>{title} <span>{items.length}</span></h3>
          {items.map(({ t, by, name, due }) => (
            <article key={t.id}>
              <a className="dt-open" href={taskLink(v, t)} aria-label={t.title} aria-describedby={"dt-meta-" + t.id}>
                <span className="dt-content">
                  <strong>{t.title}</strong>
                  <span className="dt-meta" id={"dt-meta-" + t.id}>
                    <span><UserRound aria-hidden />{by}</span>
                    {(!project || t.personal) && <span>{t.personal && <LockKeyhole aria-hidden />}{name}</span>}
                    <span className="dt-due" data-late={t.overdue}><CalendarDays aria-hidden />
                      {t.overdue && key !== "late" && "Просрочено · "}{due}
                    </span>
                  </span>
                </span>
                <ChevronRight className="dt-arrow" aria-hidden />
              </a>
              {(t.source || linked.has(t.id)) && <div className="dt-related">
                {t.source && <a href={"/m?source=" + t.source}><MessageSquare aria-hidden />Исходная реплика</a>}
                {linked.get(t.id)?.map(r =>
                  <a key={r.id} href={"/m?record=" + r.id + "&chat=" + v.chatId}><FileText aria-hidden />Материал · {r.title}</a>)}
              </div>}
            </article>
          ))}
        </section>;
      })}

      {!shown.length && <div className="dt-empty">
        {rows.length ? <>
          <Search aria-hidden /><strong>{search ? "По вашему запросу ничего не найдено." : "Нет задач по выбранным условиям"}</strong>
          <button type="button" onClick={() => {setRole("all"); setSummary("all"); setQuery("");}}>Сбросить фильтры</button>
        </> : <>
          <ListChecks aria-hidden /><strong>Открытых задач пока нет</strong>
          {canCreate && !draft && <>
            <p>Напишите в чате или продиктуйте, что нужно сделать и к какому сроку.</p>
            <blockquote>«Поставь мне задачу проверить смету завтра в 10:00»</blockquote>
          </>}
        </>}
      </div>}
    </section>
  );
}
