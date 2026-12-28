"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useId, useRef, useState, useTransition } from "react";
import { Magic } from "./magic";
import { LEADER_FOCUS } from "./mode";
import { ArrowUpRight, Hourglass, Plus, Sparkles } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { toast } from "sonner";
import { IconCalendar, IconClients, IconDashboard, IconTasks } from "@/components/icons/ryurik-icons";
import { parseTaskText } from "@/lib/ru-date";
import { saveEvent } from "@/server/calendar/actions";
import { addNote, quickTask, saveClient, saveTask } from "@/server/crm-actions";
import { addDays, dayKey } from "./dates";
import { IMPORTANCE, type Importance } from "./importance";
import { Sheet } from "./sheet";
import { appendTo, VoiceButton } from "@/components/voice-input";

type Opt = { id: string; name: string };

const TABS = [
  { href: "/m", label: LEADER_FOCUS ? "Мой день" : "Сегодня", icon: IconDashboard },
  { href: "/m/tasks", label: "Задачи", icon: IconTasks },
  { href: "/m/calendar", label: "Календарь", icon: IconCalendar },
  { href: "/m/clients", label: "Клиенты", icon: IconClients },
];

function SectionLabel({ icon: Icon, label }: { icon: typeof IconDashboard; label: string }) {
  const { pending } = useLinkStatus();
  return (
    <>
      {pending ? <Hourglass className="dm-nav-pending" aria-hidden /> : <Icon />}
      {label}
      <span className="sr-only" role="status">{pending ? `Открываю раздел «${label}»` : ""}</span>
    </>
  );
}

/** Bottom bar with the four sections and the «+» button (task, meeting, note) — on every screen of the app. */
export function Shell({ meId, users, clients, canEdit, separate }: { separate?: boolean; meId: string; users: Opt[]; clients: Opt[]; canEdit: boolean }) {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams();
  const requested = search.get("add");
  const asked = LEADER_FOCUS && requested !== "task" ? null : requested;
  const askedKind = canEdit && (KINDS as readonly (string | null)[]).includes(asked) ? (asked as Kind) : null;
  const [opened, setOpened] = useState(false);
  const open = opened || !!askedKind;
  const close = useCallback(() => {
    setOpened(false);
    if (askedKind) {
      const next = new URLSearchParams(search.toString());
      next.delete("add");
      router.replace(pathname + (next.size ? "?" + next : ""), { scroll: false });
    }
  }, [askedKind, router, pathname, search]);
  const active = (href: string) => (href === "/m" ? pathname === "/m" : pathname.startsWith(href));
  // A client card preselects its client in the «+» sheet.
  const clientHere = /^\/m\/clients\/([0-9a-f-]{36})/.exec(pathname)?.[1] ?? "";
  return (
    <>
      {canEdit ? (
        <button type="button" className="dm-fab" title={LEADER_FOCUS ? "Новая задача" : "Magic Plus"} aria-label={LEADER_FOCUS ? "Новая задача" : "Добавить: задачу, встречу, заметку или клиента"} onClick={() => setOpened(true)}><Plus />{!LEADER_FOCUS && <Sparkles className="dm-spark" />}</button>
      ) : null}
      <nav className="dm-nav" aria-label="Разделы">
        <p className="dm-nav-brand">
          <LogoMark className="size-10" />
          <span>Рюрик<small>Руководитель</small></span>
        </p>
        <div className="dm-nav-in" data-focus={LEADER_FOCUS}>
          {TABS.filter(t=>!LEADER_FOCUS || t.href==="/m" || t.href==="/m/tasks").map((t) => (
            <Link key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined}>
              <SectionLabel icon={t.icon} label={separate ? (t.href === "/m" ? "Диалоги" : "Все задачи") : t.label} />
            </Link>
          ))}
        </div>
        <div id="director-sidebar" />
        {!LEADER_FOCUS && <div className="dm-nav-foot"><Link href="/dashboard">Полная версия Рюрика <ArrowUpRight aria-hidden /></Link></div>}
      </nav>
      <Sheet open={open} title={LEADER_FOCUS ? "Новая задача" : "Добавить"} onClose={close}>
        {open && (LEADER_FOCUS
          ? <TaskForm meId={meId} users={users} clients={clients} clientHere="" onDone={close}/>
          : <AddForms first={askedKind ?? "magic"} meId={meId} users={users} clients={clients} clientHere={clientHere} onDone={close} />)}
      </Sheet>
    </>
  );
}

const KINDS = ["magic", "task", "event", "note", "client"] as const;
type Kind = (typeof KINDS)[number];

function AddForms({ first, meId, users, clients, clientHere, onDone }: { first: Kind; meId: string; users: Opt[]; clients: Opt[]; clientHere: string; onDone: () => void }) {
  const [kind, setKind] = useState<Kind>(first);
  return (
    <>
      <button type="button" className="dm-magic-tab" aria-pressed={kind==="magic"} onClick={()=>setKind("magic")}><Sparkles size={16}/> Умный разбор</button>
      <div className="dm-seg" role="group" aria-label="Что добавить">
        {([["task", "Задача"], ["event", "Встреча"], ["note", "Заметка"], ["client", "Клиент"]] as const).map(([k, l]) => (
          <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>
        ))}
      </div>
      {kind === "magic" ? <Magic meId={meId} users={users} clients={clients} context={clientHere} onDone={onDone} />
        : kind === "task" ? <TaskForm meId={meId} users={users} clients={clients} clientHere={clientHere} onDone={onDone} />
        : kind === "event" ? <EventForm clients={clients} clientHere={clientHere} onDone={onDone} />
          : kind === "note" ? <NoteForm clients={clients} clientHere={clientHere} onDone={onDone} />
            : <ClientForm onDone={onDone} />}
    </>
  );
}

const ClientSelect = ({ clients, value, required }: { clients: Opt[]; value: string; required?: boolean }) => (
  <label className="dm-field">
    <span>Клиент{required ? "" : " (необязательно)"}</span>
    <select name="clientId" className="dm-input" defaultValue={value} required={required}>
      <option value="">{required ? "Выберите клиента" : "Без клиента"}</option>
      {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
  </label>
);

/**
 * Submit without React's form action: that one clears the fields after every submit, so a refused one
 * (say, a delegated task without a deadline) would lose what was typed.
 */
const keep = (fn: (fd: FormData) => void) => (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); fn(new FormData(e.currentTarget)); };

function useSubmit(onDone: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = <T,>(fn: () => Promise<{ ok: boolean; message?: string; error?: string; fieldErrors?: Record<string, string | undefined>; data?: T }>, success: string, override = false, then?: (data: T | undefined) => void) => start(async () => {
    setError(null);
    const r = await fn();
    if (!r.ok) { setError(r.error ?? Object.values(r.fieldErrors ?? {}).filter(Boolean)[0] ?? "Не получилось"); return; }
    toast.success(override ? success : r.message ?? success);
    onDone();
    if (then) then(r.data); else router.refresh();
  });
  return { pending, error, run };
}

/** A field whose label row also has «Надиктовать». */
function SpokenField({ label, children, onText }: { label: string; children: (id: string) => React.ReactNode; onText: (t: string) => void }) {
  const id = useId();
  return (
    <div className="dm-field">
      <div className="dm-field-head"><label htmlFor={id}>{label}</label><VoiceButton onText={onText} endpoint="/api/m/voice" className="dm-voice" fileTestId="m-voice-file" /></div>
      {children(id)}
    </div>
  );
}

function TaskForm({ meId, users, clients, clientHere, onDone }: { meId: string; users: Opt[]; clients: Opt[]; clientHere: string; onDone: () => void }) {
  const { pending, error, run } = useSubmit(onDone);
  const [when, setWhen] = useState<"text" | "today" | "tomorrow" | "none">("text");
  const [priority, setPriority] = useState<Importance>("normal");
  const [personal, setPersonal] = useState(false);
  const title = useRef<HTMLTextAreaElement>(null);
  const today = dayKey(new Date());
  return (
    <form className="grid gap-3.5" onSubmit={keep((fd) => {
      const text = String(fd.get("title") ?? "").trim();
      const assignee = personal ? meId : String(fd.get("assigneeId") ?? meId);
      const clientId = String(fd.get("clientId") ?? "");
      // Plain phrase for myself: the server also finds the client named in it («позвонить Ромашке завтра»).
      if (!LEADER_FOCUS && when === "text" && assignee === meId && !clientId && !personal && priority === "normal") return run(() => quickTask(text), "Задача создана");
      const parsed = when === "text" ? parseTaskText(text) : { title: text, date: when === "today" ? today : when === "tomorrow" ? addDays(today, 1) : null, time: null };
      const out = new FormData();
      out.set("title", parsed.title || text);
      if (parsed.date) out.set("dueDate", parsed.date);
      if (parsed.time) out.set("dueTime", parsed.time);
      out.set("priority", priority);
      out.set("assigneeId", assignee);
      if (personal) out.set("personal", "true");
      if (clientId) out.set("clientId", clientId);
      run(() => saveTask(null, out), personal ? "Личная задача создана" : assignee === meId ? "Задача создана" : "Поручение отправлено", assignee !== meId || personal);
    })}>
      <SpokenField label="Что сделать" onText={(t) => appendTo(title.current, t)}>
        {(id) => <textarea ref={title} id={id} name="title" className="dm-input" required autoFocus rows={2} placeholder="Позвонить Иванову завтра в 15:00" />}
      </SpokenField>
      <div className="dm-chips" role="group" aria-label="Срок" style={{ flexWrap: "wrap", margin: 0 }}>
        {([["text", "Срок из текста"], ["today", "Сегодня"], ["tomorrow", "Завтра"], ["none", "Без срока"]] as const).map(([k, l]) => (
          <button key={k} type="button" className="dm-chip" aria-pressed={when === k} onClick={() => setWhen(k)}>{l}</button>
        ))}
      </div>
      <div className="dm-seg" role="group" aria-label="Важность" style={{ margin: 0 }}>
        {IMPORTANCE.map(([k, l]) => <button key={k} type="button" aria-pressed={priority === k} data-prio={k} onClick={() => setPriority(k)}>{l}</button>)}
      </div>
      <label className="dm-switch">
        <input type="checkbox" checked={personal} onChange={(e) => setPersonal(e.target.checked)} />
        <span><b>Личная</b><small>Видите только вы — ни команда, ни другие администраторы</small></span>
      </label>
      {personal ? null : (
        <label className="dm-field">
          <span>Кому</span>
          <select name="assigneeId" className="dm-input" defaultValue={meId}>
            {users.map((u) => <option key={u.id} value={u.id}>{u.id === meId ? `${u.name} (я)` : u.name}</option>)}
          </select>
        </label>
      )}
      {clients.length>0 && <ClientSelect clients={clients} value={clientHere} />}
      {error ? <p className="dm-error" role="alert">{error}</p> : null}
      <button type="submit" className="dm-button" data-primary disabled={pending}>{pending ? "Сохраняю…" : "Создать задачу"}</button>
    </form>
  );
}

function EventForm({ clients, clientHere, onDone }: { clients: Opt[]; clientHere: string; onDone: () => void }) {
  const { pending, error, run } = useSubmit(onDone);
  const title = useRef<HTMLInputElement>(null);
  const now = new Date();
  // The next whole hour in Moscow, within the working day.
  const h = Math.min(20, Math.max(8, Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "2-digit", hourCycle: "h23" }).format(now)) + 1));
  const pad = (n: number) => String(n).padStart(2, "0");
  return (
    <form className="grid gap-3.5" onSubmit={keep((fd) => {
      fd.set("allDay", "false");
      fd.set("remindMinutes", "30");
      fd.set("attendeeIds", "");
      run(() => saveEvent(null, fd), "Встреча добавлена");
    })}>
      <SpokenField label="Название" onText={(t) => appendTo(title.current, t)}>
        {(id) => <input ref={title} id={id} name="title" className="dm-input" required autoFocus placeholder="Встреча с клиентом" />}
      </SpokenField>
      <label className="dm-field"><span>Дата</span><input name="date" type="date" className="dm-input" required defaultValue={dayKey(now)} /></label>
      <div className="dm-pair">
        <label className="dm-field"><span>Начало</span><input name="start" type="time" className="dm-input" required defaultValue={`${pad(h)}:00`} /></label>
        <label className="dm-field"><span>Конец</span><input name="end" type="time" className="dm-input" required defaultValue={`${pad(h + 1)}:00`} /></label>
      </div>
      <label className="dm-field"><span>Место или ссылка (необязательно)</span><input name="location" className="dm-input" /></label>
      <ClientSelect clients={clients} value={clientHere} />
      {error ? <p className="dm-error" role="alert">{error}</p> : null}
      <button type="submit" className="dm-button" data-primary disabled={pending}>{pending ? "Сохраняю…" : "Добавить встречу"}</button>
    </form>
  );
}

function NoteForm({ clients, clientHere, onDone }: { clients: Opt[]; clientHere: string; onDone: () => void }) {
  const { pending, error, run } = useSubmit(onDone);
  const body = useRef<HTMLTextAreaElement>(null);
  return (
    <form className="grid gap-3.5" onSubmit={keep((fd) => run(() => addNote(fd), "Заметка сохранена"))}>
      <ClientSelect clients={clients} value={clientHere} required />
      <SpokenField label="Заметка" onText={(t) => appendTo(body.current, t)}>
        {(id) => <textarea ref={body} id={id} name="body" className="dm-input" required autoFocus={!!clientHere} placeholder="О чём договорились, что важно помнить" />}
      </SpokenField>
      {error ? <p className="dm-error" role="alert">{error}</p> : null}
      <button type="submit" className="dm-button" data-primary disabled={pending}>{pending ? "Сохраняю…" : "Сохранить заметку"}</button>
    </form>
  );
}

/** A new client in a few fields (a lead); the rest is filled in later in the full version. */
function ClientForm({ onDone }: { onDone: () => void }) {
  const router = useRouter();
  const { pending, error, run } = useSubmit(onDone);
  const [kind, setKind] = useState<"company" | "person">("company");
  const name = useRef<HTMLInputElement>(null);
  return (
    <form className="grid gap-3.5" onSubmit={keep((fd) => {
      fd.set("kind", kind);
      fd.set("status", "lead");
      run(() => saveClient(null, fd), "Клиент добавлен", true, (d) => router.push(d?.id ? `/m/clients/${d.id}` : "/m/clients"));
    })}>
      <div className="dm-seg" role="group" aria-label="Кто клиент" style={{ margin: 0 }}>
        <button type="button" aria-pressed={kind === "company"} onClick={() => setKind("company")}>Компания</button>
        <button type="button" aria-pressed={kind === "person"} onClick={() => setKind("person")}>Человек</button>
      </div>
      <SpokenField label={kind === "company" ? "Название" : "Имя и фамилия"} onText={(t) => appendTo(name.current, t)}>
        {(id) => <input ref={name} id={id} name="name" className="dm-input" required autoFocus maxLength={200} placeholder={kind === "company" ? "ООО «Ромашка»" : "Иван Петров"} />}
      </SpokenField>
      <label className="dm-field"><span>Телефон (необязательно)</span><input name="phone" type="tel" className="dm-input" autoComplete="off" /></label>
      <label className="dm-field"><span>Email (необязательно)</span><input name="email" type="email" className="dm-input" autoComplete="off" /></label>
      <p className="dm-hint" style={{ margin: 0 }}>Клиент появится со статусом «Лид». Реквизиты, контакты и сделки — в полной версии.</p>
      {error ? <p className="dm-error" role="alert">{error}</p> : null}
      <button type="submit" className="dm-button" data-primary disabled={pending}>{pending ? "Сохраняю…" : "Добавить клиента"}</button>
    </form>
  );
}
