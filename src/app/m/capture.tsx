"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useRef, useState, useTransition } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  CalendarDays,
  Check,
  ChevronDown,
  CircleCheckBig,
  Plus,
  Search,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import { VoiceButton } from "@/components/voice-input";
import { formatAgo, formatDate } from "@/lib/format";
import type { Option, Draft } from "@/lib/magic";
import { parseTaskText } from "@/lib/ru-date";
import { bestMention } from "@/lib/ru-names";
import { confirmMagic } from "@/server/magic";
import { addDays, dayKey } from "./dates";
import { Magic } from "./magic";
import { Sheet } from "./sheet";

type Directory = { meId: string; users: Option[]; clients: Option[] };
type Recent = { id: string; clientId: string; name: string; at: string; text: string };
const DirectoryContext = createContext<Directory | null>(null);

export function CaptureProvider({ children, ...data }: Directory & { children: React.ReactNode }) {
  return <DirectoryContext.Provider value={data}>{children}</DirectoryContext.Provider>;
}

// crypto.randomUUID may be unavailable on a local HTTP connection.
function requestId() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  return Array.from(b, (v, i) => ([4, 6, 8, 10].includes(i) ? "-" : "") + v.toString(16).padStart(2, "0")).join("");
}

export function Capture({ recent }: { recent: Recent[] }) {
  const { meId, users, clients } = useContext(DirectoryContext)!;
  const router = useRouter();
  const [memory, setMemory] = useState(false);
  const [text, setText] = useState("");
  const [follow, setFollow] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [client, setClient] = useState<Option | null>(null);
  const [person, setPerson] = useState(meId);
  const [panel, setPanel] = useState<"company" | "when" | "who" | null>(null);
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const [voice, setVoice] = useState(false);
  const [magic, setMagic] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ label: string; href: string } | null>(null);
  const id = useRef("");
  const waiting = busy || voice;
  const taskText = memory ? (follow ?? "") : text;
  const parsed = useMemo(() => parseTaskText(taskText), [taskText]);
  const due = date ?? parsed.date ?? "";
  const clock = time ?? parsed.time ?? "";
  const hasTask = !memory || follow !== null;
  const suggestion = useMemo(
    () => (client || text.length < 3 ? null : bestMention(text, clients)),
    [client, text, clients],
  );
  const results = useMemo(() => {
    const clean = (s: string) => s.toLowerCase().replace(/ё/g, "е");
    const q = clean(query.trim());
    if (q) return clients.filter((c) => clean(c.name).includes(q)).slice(0, 12);
    const ids = new Set(recent.map((r) => r.clientId));
    return [...clients.filter((c) => ids.has(c.id)), ...clients.filter((c) => !ids.has(c.id))].slice(0, 8);
  }, [query, clients, recent]);
  const choose = (c: Option | null) => {
    setClient(c);
    setQuery("");
    setPanel(null);
    setError("");
  };
  const hideMagic = useCallback(() => setMagic(false), []);
  const reset = () => {
    id.current = "";
    setText("");
    setFollow(null);
    setPerson(meId);
    setDate(null);
    setTime(null);
    choose(null);
    setMagic(false);
  };
  const submit = () => {
    if (waiting || !text.trim()) return;
    if (memory && !client) {
      setPanel("company");
      setError("Выберите клиента, чтобы сохранить запись в его карточке.");
      return;
    }
    if (hasTask && !taskText.trim()) {
      setError("Укажите следующий шаг или уберите задачу.");
      return;
    }
    if (hasTask && !due && (clock || person !== meId)) {
      setPanel("when");
      setError("Выберите дату задачи.");
      return;
    }
    const base = { assignee: meId, clientId: client?.id ?? "", date: "", time: "", priority: "normal" as const };
    const items: Draft[] = [];
    if (memory) items.push({ ...base, kind: "note", title: text.trim() });
    if (hasTask) items.push({ ...base, kind: "task", title: parsed.title, date: due, time: clock, assignee: person });
    if (!id.current) id.current = requestId();
    const key = id.current;
    setError("");
    start(async () => {
      try {
        const result = await confirmMagic({ id: key, items, allowConflict: false });
        if (!result.ok) {
          setError(result.error ?? "Не удалось сохранить");
          return;
        }
        const label = memory ? (hasTask ? "Запись и задача сохранены" : "Запись сохранена") : "Задача создана";
        setSaved({
          label: client ? `${label} · ${client.name}` : label,
          href: memory ? `/m/clients/${client!.id}#memory` : person === meId ? "/m/tasks" : "/m/tasks?seg=delegated",
        });
        reset();
        router.refresh();
      } catch {
        setError("Не удалось получить подтверждение. Повторите сохранение.");
      }
    });
  };
  const toggle = (p: NonNullable<typeof panel>) => {
    setPanel(panel === p ? null : p);
    setError("");
  };
  const mode = (m: boolean) => {
    setMemory(m);
    setPanel(null);
    setError("");
    setSaved(null);
    setDate(null);
    setTime(null);
    setPerson(meId);
  };
  const changeText = (s: string) => {
    setText(s);
    setError("");
    setSaved(null);
  };
  return (
    <>
      <div className="dm-capture-grid">
        <section className="dm-capture" aria-label="Быстрая запись">
          <fieldset disabled={busy} className="dm-write">
            <div className="dm-capture-head">
              <div className="dm-modes" role="group" aria-label="Что записать">
                <button
                  type="button"
                  disabled={voice}
                  aria-pressed={!memory}
                  onClick={() => {
                    if (memory) mode(false);
                  }}
                >
                  <CircleCheckBig aria-hidden />
                  Задача
                </button>
                <button
                  type="button"
                  disabled={voice}
                  aria-pressed={memory}
                  onClick={() => {
                    if (!memory) mode(true);
                  }}
                >
                  <BookOpen aria-hidden />
                  Память клиента
                </button>
              </div>
              <VoiceButton
                label="Голосом"
                endpoint="/api/m/voice"
                className="dm-voice"
                onBusyChange={setVoice}
                fileTestId="capture-audio"
                onText={(t) => {
                  setText((prev) => [prev.trim(), t].filter(Boolean).join(" "));
                  setError("");
                  setSaved(null);
                }}
              />
            </div>
            <div className="dm-write-line">
              <textarea
                rows={2}
                value={text}
                onChange={(e) => changeText(e.target.value)}
                placeholder={
                  memory
                    ? "Что обсудили, о чём договорились, что важно учесть?"
                    : "Что нужно сделать? Например, отправить договор завтра в 11:00"
                }
                aria-label={memory ? "Запись в память клиента" : "Текст задачи"}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
            </div>
            {memory && follow !== null && (
              <div className="dm-follow">
                <label className="dm-field">
                  <span>Следующий шаг</span>
                  <input
                    className="dm-input"
                    value={follow}
                    onChange={(e) => setFollow(e.target.value)}
                    placeholder="Завтра отправить расчёт"
                  />
                </label>
                <button
                  type="button"
                  aria-label="Убрать следующий шаг"
                  onClick={() => {
                    setFollow(null);
                    setPanel(null);
                    setDate(null);
                    setTime(null);
                    setPerson(meId);
                    setError("");
                  }}
                >
                  <X />
                </button>
              </div>
            )}
            <div className="dm-pills">
              <button type="button" data-filled={!!client} aria-expanded={panel === "company"} onClick={() => toggle("company")}>
                <Building2 />
                <span>{client?.name ?? (memory ? "Выбрать клиента" : "Клиент")}</span>
                <ChevronDown />
              </button>
              {hasTask ? (
                <>
                  <button type="button" data-filled={!!(due || clock)} aria-expanded={panel === "when"} onClick={() => toggle("when")}>
                    <CalendarDays />
                    {due ? formatDate(due + "T12:00:00+03:00").replace(/ \d{4}$/, "") : "Срок"} {clock}
                  </button>
                  <button type="button" data-filled={person !== meId} aria-expanded={panel === "who"} onClick={() => toggle("who")}>
                    <UserRound />
                    <span>{person === meId ? "Мне" : users.find((u) => u.id === person)?.name}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setFollow("");
                    setPanel(null);
                  }}
                >
                  <Plus />
                  Добавить задачу
                </button>
              )}
            </div>
            {suggestion && panel !== "company" && (
              <button className="dm-suggest" type="button" onClick={() => choose(suggestion)}>
                Связать с «{suggestion.name}»? <Check />
              </button>
            )}
            {panel === "company" && (
              <div className="dm-pick">
                <label className="dm-lookup">
                  <Search />
                  <input
                    autoFocus
                    aria-label="Поиск клиента"
                    placeholder="Название клиента"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
                <div className="dm-results">
                  {client && (
                    <button type="button" onClick={() => choose(null)}>
                      Убрать привязку
                    </button>
                  )}
                  {results.map((c) => (
                    <button type="button" key={c.id} onClick={() => choose(c)}>
                      {c.name}
                      {clients.some((other) => other.id !== c.id && other.name === c.name)
                        ? ` · ${c.id.slice(0, 6)}`
                        : ""}
                      {client?.id === c.id && <Check />}
                    </button>
                  ))}
                  {!results.length && <Link href="/m?add=client">Создать клиента</Link>}
                </div>
              </div>
            )}
            {panel === "when" && (
              <div className="dm-pick">
                <div className="dm-pills">
                  {["Сегодня", "Завтра", "Без срока"].map((x, i) => (
                    <button
                      type="button"
                      key={x}
                      onClick={() => {
                        setDate(i === 2 ? "" : addDays(dayKey(new Date()), i));
                        if (i === 2) setTime("");
                        setError("");
                      }}
                    >
                      {x}
                    </button>
                  ))}
                </div>
                <div className="dm-pair">
                  <label className="dm-field">
                    <span>Дата</span>
                    <input className="dm-input" type="date" value={due} onChange={(e) => setDate(e.target.value)} />
                  </label>
                  <label className="dm-field">
                    <span>Время, МСК</span>
                    <input className="dm-input" type="time" value={clock} onChange={(e) => setTime(e.target.value)} />
                  </label>
                </div>
              </div>
            )}
            {panel === "who" && (
              <label className="dm-field">
                <span>Исполнитель</span>
                <select
                  className="dm-input"
                  value={person}
                  onChange={(e) => {
                    setPerson(e.target.value);
                    setPanel(null);
                  }}
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.id === meId ? "Мне" : u.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {error && (
              <p role="alert" className="dm-error">
                {error}
              </p>
            )}
            <div className="dm-save-row">
              {!memory && (
                <button className="dm-open-magic" type="button" title="Разобрать текст на задачи, встречи и заметки" disabled={waiting} onClick={() => setMagic(true)}>
                  <Sparkles />
                  Magic Plus
                </button>
              )}
              <kbd className="dm-save-key" aria-hidden>Ctrl + Enter</kbd>
              <button
                className="dm-button"
                type="button"
                data-primary
                aria-keyshortcuts="Control+Enter Meta+Enter"
                disabled={waiting || !text.trim()}
                onClick={submit}
              >
                <Check />
                {busy
                  ? "Сохраняю…"
                  : memory
                    ? hasTask
                      ? "Сохранить запись и задачу"
                      : "Сохранить в память"
                    : person !== meId
                      ? "Поручить"
                      : "Записать задачу"}
              </button>
            </div>
          </fieldset>
          {saved && (
            <p role="status" className="dm-saved">
              <Link href={saved.href}>
                {saved.label} <ArrowUpRight />
              </Link>
            </p>
          )}
        </section>
        <section className="dm-recent" aria-label="Недавние записи">
          <header>
            <h2>Память клиентов</h2>
            <Link href="/m/clients">
              Все клиенты <ArrowUpRight />
            </Link>
          </header>
          {recent.length ? (
            recent.map((r) => (
              <Link className="dm-recent-row" key={r.id} href={`/m/clients/${r.clientId}#memory`}>
                <span className="dm-initial">
                  {r.name
                    .replace(/^(ооо|ип|ао)\s+/i, "")
                    .replace(/[«"]/g, "")
                    .slice(0, 1)}
                </span>
                <span>
                  <b>{r.name}</b>
                  <small>{r.text}</small>
                </span>
                <time suppressHydrationWarning>{formatAgo(r.at)}</time>
              </Link>
            ))
          ) : (
            <div className="dm-recent-empty">
              <BookOpen />
              <p>Сохраните договорённость, чтобы быстро найти её в карточке клиента.</p>
              <button
                disabled={waiting}
                onClick={() => {
                  mode(true);
                  setPanel("company");
                }}
              >
                <Plus aria-hidden /> Добавить запись
              </button>
            </div>
          )}
        </section>
      </div>
      <Sheet title="Magic Plus" open={magic} onClose={hideMagic}>
        {magic && (
          <Magic
            meId={meId}
            clients={clients}
            users={users}
            context={client?.id ?? ""}
            initialText={text}
            onDone={reset}
          />
        )}
      </Sheet>
    </>
  );
}
