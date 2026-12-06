"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { addDays, addMonths, addWeeks, eachDayOfInterval, format, isSameDay, isSameMonth, isToday, parseISO } from "date-fns";
import { ru } from "date-fns/locale";
import { TZDate } from "@date-fns/tz";
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Loader2, MapPin, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClientPicker } from "@/components/crm/client-picker";
import { SelectField, TextField } from "@/components/crm/fields";
import { FormDialog } from "@/components/crm/form-dialog";
import { cn } from "@/lib/utils";
import { deleteEvent, moveEvent, resizeEvent, saveEvent } from "@/server/calendar/actions";

export type CalView = "month" | "week" | "day" | "agenda";
type Ev = {
  id: string; title: string; description: string | null; location: string | null; startAt: string; endAt: string; allDay: boolean; color: string | null;
  clientId: string | null; clientName: string | null; attendeeIds: string[]; remindMinutes: number | null; source: string;
};
type Tk = { id: string; title: string; dueAt: string; dueHasTime: boolean; clientId: string | null; clientName: string | null; assigneeName: string | null; priority: string };
type Draft = { event?: Ev; date: string; start?: string; end?: string };

const TZ = "Europe/Moscow";
const msk = (iso: string | Date) => new TZDate(new Date(iso), TZ);
const ymd = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(d);
const hm = (iso: string) => format(msk(iso), "HH:mm");
const minutesOf = (iso: string) => { const m = msk(iso); return m.getHours() * 60 + m.getMinutes(); };
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
const atMsk = (day: string, min: number) => new Date(`${day}T${clock(min)}:00+03:00`).toISOString();
/** Events that may be dragged: not from an external calendar (it owns them), and only for those who may edit. */
const movable = (e: Ev, canEdit: boolean) => canEdit && e.source !== "caldav";
const HOUR = 48;
const COLORS: Record<string, string> = {
  auto: "var(--primary)", blue: "oklch(0.6 0.15 240)", green: "oklch(0.6 0.13 155)", amber: "oklch(0.72 0.15 70)",
  red: "oklch(0.6 0.19 20)", violet: "oklch(0.6 0.17 295)", slate: "oklch(0.55 0.02 265)",
};
const evColor = (e: Ev) => COLORS[e.color ?? "auto"] ?? COLORS.auto;
/** Tinted fill + coloured edge + normal ink: readable in light and dark themes. */
const evStyle = (e: Ev) => ({ background: `color-mix(in oklch, ${evColor(e)} 22%, var(--card))`, borderLeft: `3px solid ${evColor(e)}` });

export function CalendarView({ view, who, anchor, events: serverEvents, tasks, users, clients, meId, settings, canEdit = true }: {
  view: CalView; who: string; anchor: string; from: string; to: string; events: Ev[]; tasks: Tk[]; meId: string; canEdit?: boolean;
  users: { id: string; name: string }[]; clients: { id: string; name: string }[];
  settings: { defaultRemindMinutes: number; dayStartHour: number; dayEndHour: number; defaultDurationMin: number };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [draft, setDraft] = useState<Draft | null>(null);
  // Drag results show at once; the server answer (refresh) replaces them, a refusal puts the event back.
  const [overrides, setOverrides] = useState<Record<string, { startAt: string; endAt: string }>>({});
  const [prevEvents, setPrevEvents] = useState(serverEvents);
  if (prevEvents !== serverEvents) {
    setPrevEvents(serverEvents);
    setOverrides({});
  }
  const events = useMemo(() => serverEvents.map((e) => (overrides[e.id] ? { ...e, ...overrides[e.id] } : e)), [serverEvents, overrides]);
  const change = (e: Ev, startAt: string, endAt: string, kind: "move" | "resize") => {
    setOverrides((o) => ({ ...o, [e.id]: { startAt, endAt } }));
    start(async () => {
      const r = kind === "move" ? await moveEvent(e.id, startAt) : await resizeEvent(e.id, endAt);
      if (!r.ok) {
        setOverrides((o) => { const n = { ...o }; delete n[e.id]; return n; });
        toast.error(r.error ?? "Не получилось");
      } else {
        const undo = { label: "Вернуть", onClick: () => void (async () => {
          setOverrides((o) => ({ ...o, [e.id]: { startAt: e.startAt, endAt: e.endAt } }));
          const back = kind === "move" ? await moveEvent(e.id, e.startAt) : await resizeEvent(e.id, e.endAt);
          if (back.ok) toast.success(`«${e.title}» возвращено`); else toast.error(back.error ?? "Не получилось вернуть");
          router.refresh();
        })() };
        toast.success(kind === "move" ? `«${e.title}» → ${format(msk(startAt), "d MMM, HH:mm", { locale: ru })}` : `«${e.title}» до ${hm(endAt)}`, { action: undo, duration: 8000 });
      }
      router.refresh();
    });
  };
  const a = parseISO(anchor);
  const go = (patch: { view?: CalView; date?: string; who?: string }) => {
    const p = new URLSearchParams({ view: patch.view ?? view, date: patch.date ?? anchor, who: patch.who ?? who });
    if (p.get("who") === "me") p.delete("who");
    start(() => router.replace(`/calendar?${p}`, { scroll: false }));
  };
  const step = (dir: 1 | -1) => go({ date: ymd(view === "month" ? addMonths(a, dir) : view === "week" ? addWeeks(a, dir) : view === "day" ? addDays(a, dir) : addMonths(a, dir)) });

  // Phones get the agenda by default.
  useEffect(() => {
    if (!new URLSearchParams(window.location.search).has("view") && window.innerWidth < 768) go({ view: "agenda" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const title = view === "month" ? format(a, "LLLL yyyy", { locale: ru })
    : view === "week" ? `${format(addDays(a, -((a.getDay() + 6) % 7)), "d MMM", { locale: ru })} — ${format(addDays(a, 6 - ((a.getDay() + 6) % 7)), "d MMM yyyy", { locale: ru })}`
      : view === "day" ? format(a, "EEEE, d MMMM", { locale: ru }) : `С ${format(a, "d MMMM", { locale: ru })}`;

  return (
    <div className="flex w-full flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="sr-only">Календарь</h1>
        <h2 className="mr-2 text-xl font-semibold tracking-tight first-letter:uppercase sm:text-2xl" aria-live="polite">{title}</h2>
        <div className="flex items-center gap-1">
          <Button variant="outline" size="icon-sm" onClick={() => step(-1)} aria-label="Назад"><ChevronLeft /></Button>
          <Button variant="outline" size="sm" onClick={() => go({ date: ymd(new Date()) })}>Сегодня</Button>
          <Button variant="outline" size="icon-sm" onClick={() => step(1)} aria-label="Вперёд"><ChevronRight /></Button>
          {pending ? <Loader2 className="ml-1 size-4 animate-spin text-muted-foreground" /> : null}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="Вид календаря">
            {([["month", "Месяц"], ["week", "Неделя"], ["day", "День"], ["agenda", "Список"]] as const).map(([v, l]) => (
              <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => go({ view: v })}
                className={cn("rounded-lg px-2.5 py-1 text-sm", view === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}>{l}</button>
            ))}
          </div>
          <Select value={who} onValueChange={(w) => go({ who: w })}>
            <SelectTrigger size="sm" aria-label="Чей календарь" className="w-auto"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="me">Мой</SelectItem>
              <SelectItem value="all">Вся команда</SelectItem>
              {users.filter((u) => u.id !== meId).map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" onClick={() => setDraft({ date: isToday(a) || view !== "day" ? ymd(new Date()) : anchor })}><Plus />Событие</Button>
        </div>
      </div>

      {view === "month" ? <MonthGrid anchor={a} events={events} tasks={tasks} canEdit={canEdit} onDay={(d) => go({ view: "day", date: d })} onNew={(d) => setDraft({ date: d })} onOpen={(e) => setDraft({ event: e, date: ymd(new Date(e.startAt)) })}
          onMoveDay={(e, day) => {
            const startAt = e.allDay ? new Date(`${day}T00:00:00+03:00`).toISOString() : atMsk(day, minutesOf(e.startAt));
            change(e, startAt, new Date(new Date(startAt).getTime() + (new Date(e.endAt).getTime() - new Date(e.startAt).getTime())).toISOString(), "move");
          }} />
        : view === "agenda" ? <Agenda anchor={a} events={events} tasks={tasks} onOpen={(e) => setDraft({ event: e, date: ymd(new Date(e.startAt)) })} />
          : <TimeGrid days={view === "week" ? 7 : 1} anchor={a} events={events} tasks={tasks} settings={settings} canEdit={canEdit}
              onNew={(d, h, end) => setDraft({ date: d, start: h, end })} onOpen={(e) => setDraft({ event: e, date: ymd(new Date(e.startAt)) })}
              onChange={change} />}

      <EventDialog draft={draft} onClose={() => setDraft(null)} users={users} clients={clients} meId={meId} settings={settings} />
    </div>
  );
}

function dayItems(day: Date, events: Ev[], tasks: Tk[]) {
  const evs = events.filter((e) => {
    const s = msk(e.startAt), en = msk(e.endAt);
    return isSameDay(s, day) || (s < day && en > day) || (e.allDay && s <= day && en >= day);
  });
  const tks = tasks.filter((t) => isSameDay(msk(t.dueAt), day));
  return { evs, tks };
}

function MonthGrid({ anchor, events, tasks, canEdit, onDay, onNew, onOpen, onMoveDay }: {
  anchor: Date; events: Ev[]; tasks: Tk[]; canEdit: boolean; onDay: (d: string) => void; onNew: (d: string) => void; onOpen: (e: Ev) => void;
  onMoveDay: (e: Ev, day: string) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const first = addDays(new Date(anchor.getFullYear(), anchor.getMonth(), 1), -((new Date(anchor.getFullYear(), anchor.getMonth(), 1).getDay() + 6) % 7));
  const days = eachDayOfInterval({ start: first, end: addDays(first, 41) });
  return (
    <div className="overflow-hidden rounded-2xl border">
      <div className="grid grid-cols-7 border-b bg-muted/40 text-center text-xs text-muted-foreground">
        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => <div key={d} className="py-1.5">{d}</div>)}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const { evs, tks } = dayItems(day, events, tasks);
          const items = [...evs.map((e) => ({ k: `e${e.id}`, node: (
            <button key={e.id} type="button" onClick={(ev) => { ev.stopPropagation(); onOpen(e); }}
              draggable={movable(e, canEdit)}
              onDragStart={(ev) => { ev.dataTransfer.setData("text/x-ryurik-event", e.id); ev.dataTransfer.effectAllowed = "move"; setDragId(e.id); }}
              onDragEnd={() => { setDragId(null); setOver(null); }}
              className={cn("flex w-full min-w-0 items-center gap-1 rounded px-1 text-left text-[11px] hover:bg-muted", movable(e, canEdit) && "cursor-grab active:cursor-grabbing", dragId === e.id && "ry-dragging")}>
              <span className="size-1.5 shrink-0 rounded-full" style={{ background: evColor(e) }} />
              {!e.allDay ? <span className="tabular text-muted-foreground">{hm(e.startAt)}</span> : null}
              <span className="truncate">{e.title}</span>
            </button>) })),
            ...tks.map((t) => ({ k: `t${t.id}`, node: (
              <div key={t.id} className="flex min-w-0 items-center gap-1 px-1 text-[11px] text-muted-foreground"><CircleCheck className="size-3 shrink-0" /><span className="truncate">{t.title}</span></div>) }))];
          return (
            <div key={day.toISOString()} onClick={() => onNew(ymd(day))}
              onDragOver={(ev) => { if (!dragId) return; ev.preventDefault(); ev.dataTransfer.dropEffect = "move"; if (over !== ymd(day)) setOver(ymd(day)); }}
              onDragLeave={() => setOver((o) => (o === ymd(day) ? null : o))}
              onDrop={(ev) => {
                ev.preventDefault();
                const id = ev.dataTransfer.getData("text/x-ryurik-event");
                const e = events.find((x) => x.id === id);
                setOver(null); setDragId(null);
                if (e && ymd(msk(e.startAt)) !== ymd(day)) onMoveDay(e, ymd(day));
              }}
              className={cn("group/day min-h-24 cursor-pointer border-r border-b p-1 text-left transition-colors sm:min-h-28 [&:nth-child(7n)]:border-r-0", !isSameMonth(day, anchor) && "bg-muted/30 text-muted-foreground", over === ymd(day) && "ry-drop-target")}>
              <div className="mb-0.5 flex items-center justify-between">
                <button type="button" onClick={(e) => { e.stopPropagation(); onDay(ymd(day)); }} aria-label={format(day, "d MMMM, EEEE", { locale: ru })}
                  className={cn("flex size-6 items-center justify-center rounded-full text-xs hover:bg-muted", isToday(day) && "bg-primary font-semibold text-primary-foreground hover:bg-primary")}>
                  {format(day, "d")}
                </button>
                <button type="button" onClick={(e) => { e.stopPropagation(); onNew(ymd(day)); }} aria-label={`Новое событие ${format(day, "d MMMM", { locale: ru })}`}
                  className="flex size-6 items-center justify-center rounded-full text-muted-foreground opacity-0 group-hover/day:opacity-100 hover:bg-muted focus-visible:opacity-100">
                  <Plus className="size-3.5" />
                </button>
              </div>
              <div className="grid gap-0.5">
                {items.slice(0, 3).map((i) => i.node)}
                {items.length > 3 ? <button type="button" onClick={(e) => { e.stopPropagation(); onDay(ymd(day)); }} className="px-1 text-left text-[11px] text-primary">ещё {items.length - 3}</button> : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type Gesture = { kind: "move" | "resize" | "select"; ev?: Ev; day: string; from: number; to: number; grab: number; x: number; y: number; active: boolean };
const SNAP = 15;

function TimeGrid({ days, anchor, events, tasks, settings, canEdit, onNew, onOpen, onChange }: {
  days: number; anchor: Date; events: Ev[]; tasks: Tk[]; settings: { dayStartHour: number; dayEndHour: number }; canEdit: boolean;
  onNew: (d: string, h: string, end?: string) => void; onOpen: (e: Ev) => void; onChange: (e: Ev, startAt: string, endAt: string, kind: "move" | "resize") => void;
}) {
  const [g, setG] = useState<Gesture | null>(null);
  const justDragged = useRef(false);
  const dayStart = settings.dayStartHour * 60, dayEnd = settings.dayEndHour * 60;
  /** Where the pointer is on the grid: which day column and which minute (snapped). */
  const pointAt = (x: number, y: number) => {
    const col = document.elementsFromPoint(x, y).find((el) => el instanceof HTMLElement && el.dataset.day) as HTMLElement | undefined;
    if (!col) return null;
    const r = col.getBoundingClientRect();
    const raw = dayStart + ((y - r.top) / HOUR) * 60;
    return { day: col.dataset.day!, min: Math.max(dayStart, Math.min(dayEnd, Math.round(raw / SNAP) * SNAP)) };
  };
  const begin = (e: React.PointerEvent, kind: Gesture["kind"], ev?: Ev) => {
    if (!canEdit || e.button !== 0 || (ev && !movable(ev, canEdit))) return;
    const p = pointAt(e.clientX, e.clientY);
    if (!p) return;
    // An event keeps the pointer from the start; an empty slot only once it is really a drag, so a plain click still
    // reaches the slot button («новое событие в 10:00»).
    if (kind !== "select") (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const from = ev ? minutesOf(ev.startAt) : p.min, to = ev ? minutesOf(ev.endAt) : p.min + SNAP;
    setG({ kind, ev, day: ev ? ymd(msk(ev.startAt)) : p.day, from, to, grab: ev ? p.min - from : 0, x: e.clientX, y: e.clientY, active: false });
  };
  const moveTo = (e: React.PointerEvent) => {
    if (!g) return;
    const active = g.active || Math.abs(e.clientX - g.x) + Math.abs(e.clientY - g.y) > 5;
    if (active && !g.active && g.kind === "select") (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const p = pointAt(e.clientX, e.clientY);
    if (!p) return setG({ ...g, active });
    if (g.kind === "move") {
      const len = minutesOf(g.ev!.endAt) - minutesOf(g.ev!.startAt);
      const from = Math.max(dayStart, Math.min(dayEnd - len, p.min - g.grab));
      setG({ ...g, active, day: p.day, from, to: from + len });
    } else if (g.kind === "resize") setG({ ...g, active, to: Math.max(g.from + SNAP, p.min) });
    else setG({ ...g, active, to: p.day === g.day ? p.min : g.to });
  };
  const end = () => {
    if (!g) return;
    setG(null);
    if (!g.active) return;
    justDragged.current = true;
    setTimeout(() => { justDragged.current = false; }, 0);
    if (g.kind === "select") {
      const a = Math.min(g.from, g.to), b = Math.max(g.from, g.to);
      onNew(g.day, clock(a), clock(Math.max(b, a + SNAP)));
    } else if (g.ev) {
      const startAt = atMsk(g.day, g.from), endAt = atMsk(g.day, g.to);
      if (startAt !== new Date(g.ev.startAt).toISOString() || endAt !== new Date(g.ev.endAt).toISOString()) onChange(g.ev, startAt, endAt, g.kind === "move" ? "move" : "resize");
    }
  };
  const start = days === 7 ? addDays(anchor, -((anchor.getDay() + 6) % 7)) : anchor;
  const cols = eachDayOfInterval({ start, end: addDays(start, days - 1) });
  const hours = Array.from({ length: settings.dayEndHour - settings.dayStartHour }, (_, i) => settings.dayStartHour + i);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);
  const nowM = msk(now);
  const nowTop = (nowM.getHours() - settings.dayStartHour) * HOUR + (nowM.getMinutes() / 60) * HOUR;

  return (
    <div className="overflow-hidden rounded-2xl border">
      <div className="grid border-b bg-muted/30" style={{ gridTemplateColumns: `3.5rem repeat(${days}, minmax(0, 1fr))` }}>
        <div />
        {cols.map((d) => {
          const { evs, tks } = dayItems(d, events.filter((e) => e.allDay), tasks);
          return (
            <div key={d.toISOString()} className="min-w-0 border-l px-1.5 py-1.5">
              <div className={cn("text-xs", isToday(d) ? "font-semibold text-primary" : "text-muted-foreground")}>{format(d, days === 7 ? "EEEEEE, d" : "EEEE, d MMMM", { locale: ru })}</div>
              <div className="mt-1 grid gap-0.5">
                {evs.map((e) => <button key={e.id} type="button" onClick={() => onOpen(e)} className="truncate rounded px-1 text-left text-[11px] text-foreground" style={evStyle(e)}>{e.title}</button>)}
                {tks.map((t) => (
                  <Link key={t.id} href={t.clientId ? `/clients/${t.clientId}` : "/tasks"} className="flex min-w-0 items-center gap-1 rounded bg-background px-1 text-[11px] text-muted-foreground ring-1 ring-border">
                    <CircleCheck className="size-3 shrink-0" /><span className="truncate">{t.dueHasTime ? `${hm(t.dueAt)} ` : ""}{t.title}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <div className="relative max-h-[calc(100dvh-15rem)] overflow-y-auto">
        <div className="grid" style={{ gridTemplateColumns: `3.5rem repeat(${days}, minmax(0, 1fr))` }}>
          <div>{hours.map((h) => <div key={h} style={{ height: HOUR }} className="pr-2 text-right text-[11px] text-muted-foreground tabular">{`${String(h).padStart(2, "0")}:00`}</div>)}</div>
          {cols.map((d) => {
            const timed = events.filter((e) => !e.allDay && isSameDay(msk(e.startAt), d));
            const lanes = layoutLanes(timed);
            return (
              <div key={d.toISOString()} className={cn("relative touch-pan-y border-l", g?.active && g.day === ymd(d) && "bg-accent/20")} data-day={ymd(d)}
                onPointerDown={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.slot === "hour") begin(e, "select"); }}
                onPointerMove={moveTo} onPointerUp={end} onPointerCancel={() => setG(null)}>
                {hours.map((h) => (
                  <button key={h} type="button" data-slot="hour" aria-label={`Новое событие ${format(d, "d MMMM", { locale: ru })} в ${h}:00`}
                    onClick={() => { if (!justDragged.current) onNew(ymd(d), `${String(h).padStart(2, "0")}:00`); }}
                    style={{ height: HOUR }} className="block w-full border-b border-dashed border-border/60 hover:bg-accent/40" />
                ))}
                {g?.active && g.kind === "select" && g.day === ymd(d) ? (
                  <div className="pointer-events-none absolute inset-x-1 z-10 rounded-md border-2 border-primary/60 bg-primary/10 px-1.5 text-[11px] font-medium text-primary"
                    style={{ top: ((Math.min(g.from, g.to) - dayStart) / 60) * HOUR, height: Math.max(12, (Math.abs(g.to - g.from) / 60) * HOUR) }}>
                    {clock(Math.min(g.from, g.to))}–{clock(Math.max(g.from, g.to))}
                  </div>
                ) : null}
                {g?.active && g.ev && g.kind !== "select" && g.day === ymd(d) ? (
                  <div className="pointer-events-none absolute inset-x-1 z-20 overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] leading-tight shadow-lg ring-2 ring-primary/50"
                    style={{ top: ((g.from - dayStart) / 60) * HOUR, height: Math.max(22, ((g.to - g.from) / 60) * HOUR - 2), ...evStyle(g.ev) }}>
                    <div className="truncate font-medium">{g.ev.title}</div>
                    <div className="truncate tabular">{clock(g.from)}–{clock(g.to)}</div>
                  </div>
                ) : null}
                {timed.map((e) => {
                  const s = msk(e.startAt), en = msk(e.endAt);
                  const top = Math.max(0, (s.getHours() - settings.dayStartHour) * HOUR + (s.getMinutes() / 60) * HOUR);
                  const height = Math.max(22, ((en.getTime() - s.getTime()) / 3_600_000) * HOUR - 2);
                  const { lane, lanes: n } = lanes.get(e.id) ?? { lane: 0, lanes: 1 };
                  return (
                    <button key={e.id} type="button" onClick={() => { if (!justDragged.current) onOpen(e); }} data-testid={`event-${e.title}`}
                      onPointerDown={(p) => { p.stopPropagation(); begin(p, "move", e); }} onPointerMove={moveTo} onPointerUp={end} onPointerCancel={() => setG(null)}
                      className={cn("group/ev absolute flex flex-col justify-start overflow-hidden rounded-md px-1.5 py-0.5 text-left text-[11px] leading-tight text-foreground shadow-sm ring-1 ring-background transition-shadow hover:shadow-md",
                        movable(e, canEdit) && "cursor-grab touch-none active:cursor-grabbing", g?.active && g.ev?.id === e.id && "opacity-35")}
                      style={{ top, height, left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)`, ...evStyle(e) }}>
                      <div className="truncate font-medium">{e.title}</div>
                      <div className="truncate">{hm(e.startAt)}–{hm(e.endAt)}{e.clientName ? ` · ${e.clientName}` : ""}</div>
                      {movable(e, canEdit) ? (
                        <span aria-hidden onPointerDown={(p) => { p.stopPropagation(); begin(p, "resize", e); }}
                          className="absolute inset-x-0 bottom-0 h-1.5 cursor-ns-resize opacity-0 group-hover/ev:bg-foreground/15 group-hover/ev:opacity-100" />
                      ) : null}
                    </button>
                  );
                })}
                {isToday(d) && nowTop >= 0 && nowTop <= hours.length * HOUR ? (
                  <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-destructive" style={{ top: nowTop }} aria-hidden>
                    <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-destructive" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Side-by-side lanes for events that overlap in time: each gets its lane and the lane count of its overlap group. */
function layoutLanes<T extends { id: string; startAt: string | Date; endAt: string | Date }>(list: T[]) {
  const sorted = [...list].sort((a, b) => +new Date(a.startAt) - +new Date(b.startAt) || +new Date(b.endAt) - +new Date(a.endAt));
  const out = new Map<string, { lane: number; lanes: number }>();
  let group: T[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -Infinity;
  const flush = () => { for (const e of group) out.get(e.id)!.lanes = laneEnds.length; group = []; laneEnds = []; };
  for (const e of sorted) {
    const s = +new Date(e.startAt), en = Math.max(+new Date(e.endAt), s + 15 * 60_000);
    if (s >= groupEnd) { flush(); groupEnd = -Infinity; }
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane < 0) { lane = laneEnds.length; laneEnds.push(en); } else laneEnds[lane] = en;
    out.set(e.id, { lane, lanes: 1 });
    group.push(e);
    groupEnd = Math.max(groupEnd, en);
  }
  flush();
  return out;
}

function Agenda({ anchor, events, tasks, onOpen }: { anchor: Date; events: Ev[]; tasks: Tk[]; onOpen: (e: Ev) => void }) {
  const days = eachDayOfInterval({ start: anchor, end: addDays(anchor, 30) })
    .map((d) => ({ d, ...dayItems(d, events, tasks) }))
    .filter((x) => x.evs.length || x.tks.length);
  if (!days.length) return <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed py-16 text-sm text-muted-foreground"><CalendarDays className="size-8 opacity-50" />Ближайший месяц свободен</div>;
  return (
    <div className="grid gap-4">
      {days.map(({ d, evs, tks }) => (
        <section key={d.toISOString()} className="grid gap-1.5">
          <h3 className={cn("text-sm font-semibold first-letter:uppercase", isToday(d) && "text-primary")}>{format(d, "EEEE, d MMMM", { locale: ru })}{isToday(d) ? " · сегодня" : ""}</h3>
          {evs.map((e) => (
            <button key={e.id} type="button" onClick={() => onOpen(e)} className="flex items-start gap-3 rounded-xl border bg-card p-3 text-left hover:bg-muted/50" data-testid={`event-${e.title}`}>
              <span className="mt-1 h-8 w-1 shrink-0 rounded-full" style={{ background: evColor(e) }} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{e.title}</div>
                <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                  <span className="tabular">{e.allDay ? "Весь день" : `${hm(e.startAt)}–${hm(e.endAt)}`}</span>
                  {e.location ? <span className="inline-flex items-center gap-1"><MapPin className="size-3" />{e.location}</span> : null}
                  {e.clientName ? <span>{e.clientName}</span> : null}
                </div>
              </div>
            </button>
          ))}
          {tks.map((t) => (
            <Link key={t.id} href={t.clientId ? `/clients/${t.clientId}` : "/tasks"} className="flex items-center gap-3 rounded-xl border border-dashed p-3 text-sm hover:bg-muted/50">
              <CircleCheck className="size-4 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className="text-xs text-muted-foreground">{t.dueHasTime ? hm(t.dueAt) : "задача"}{t.clientName ? ` · ${t.clientName}` : ""}</span>
            </Link>
          ))}
        </section>
      ))}
    </div>
  );
}

function EventDialog({ draft, onClose, users, clients, meId, settings }: {
  draft: Draft | null; onClose: () => void; users: { id: string; name: string }[]; clients: { id: string; name: string }[]; meId: string;
  settings: { defaultRemindMinutes: number; defaultDurationMin: number };
}) {
  const router = useRouter();
  const e = draft?.event;
  const [allDay, setAllDay] = useState(e?.allDay ?? false);
  const [attendees, setAttendees] = useState<string[]>(e?.attendeeIds ?? [meId]);
  const [prevDraft, setPrevDraft] = useState(draft);
  if (prevDraft !== draft) {
    setPrevDraft(draft);
    setAllDay(draft?.event?.allDay ?? false);
    setAttendees(draft?.event?.attendeeIds ?? [meId]);
  }
  const startDefault = e ? hm(e.startAt) : draft?.start ?? "10:00";
  const endDefault = useMemo(() => {
    if (e) return hm(e.endAt);
    if (draft?.end) return draft.end;
    const [h, m] = (draft?.start ?? "10:00").split(":").map(Number);
    const t = h * 60 + m + settings.defaultDurationMin;
    return `${String(Math.floor(t / 60) % 24).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
  }, [e, draft?.start, draft?.end, settings.defaultDurationMin]);
  const [, start] = useTransition();
  return (
    <FormDialog
      open={!!draft} onOpenChange={(o) => !o && onClose()} title={e ? "Событие" : "Новое событие"} submitLabel={e ? "Сохранить" : "Создать"}
      onSubmit={(fd) => { fd.set("allDay", String(allDay)); fd.set("attendeeIds", attendees.join(",")); return saveEvent(e?.id ?? null, fd); }}
      onDone={() => router.refresh()}
    >
      {(err) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <TextField className="sm:col-span-2" name="title" label="Название" defaultValue={e?.title} error={err.title} required autoFocus />
          <TextField name="date" label="Дата" type="date" defaultValue={draft?.date} error={err.date} required />
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={allDay} onChange={(x) => setAllDay(x.target.checked)} className="size-4 accent-[var(--primary)]" />Весь день
          </label>
          {!allDay ? (
            <>
              <TextField name="start" label="Начало" type="time" defaultValue={startDefault} />
              <TextField name="end" label="Окончание" type="time" defaultValue={endDefault} />
            </>
          ) : null}
          <TextField className="sm:col-span-2" name="location" label="Место или ссылка на звонок" defaultValue={e?.location ?? ""} />
          <div className="sm:col-span-2"><ClientPicker optional options={clients} defaultValue={e?.clientId} /></div>
          <SelectField name="remindMinutes" label="Напомнить в Telegram" defaultValue={String(e ? e.remindMinutes ?? "none" : settings.defaultRemindMinutes)}
            options={[["none", "Не напоминать"], ["0", "В момент начала"], ["10", "За 10 минут"], ["30", "За 30 минут"], ["60", "За час"], ["1440", "За сутки"]].map(([v, l]) => ({ value: v, label: l }))} />
          <SelectField name="color" label="Цвет" defaultValue={e?.color ?? "auto"}
            options={[["auto", "Как акцент"], ["blue", "Синий"], ["green", "Зелёный"], ["amber", "Янтарный"], ["red", "Красный"], ["violet", "Фиолетовый"], ["slate", "Серый"]].map(([v, l]) => ({
              value: v, label: <span className="flex items-center gap-2"><span className="size-3 rounded-full" style={{ background: COLORS[v] }} />{l}</span> }))} />
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm font-medium">Участники</legend>
            <div className="flex flex-wrap gap-2">
              {users.map((u) => (
                <label key={u.id} className={cn("flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-sm", attendees.includes(u.id) && "border-primary bg-accent text-accent-foreground")}>
                  <input type="checkbox" className="sr-only" checked={attendees.includes(u.id)} disabled={u.id === meId}
                    onChange={(x) => setAttendees((a) => (x.target.checked ? [...a, u.id] : a.filter((i) => i !== u.id)))} />
                  {u.name}{u.id === meId ? " (вы)" : ""}
                </label>
              ))}
            </div>
          </fieldset>
          <TextField className="sm:col-span-2" multiline name="description" label="Описание" defaultValue={e?.description ?? ""} />
          {e ? (
            <Button type="button" variant="ghost" className="w-fit text-destructive sm:col-span-2"
              onClick={() => confirm(`Удалить «${e.title}»?`) && start(async () => { const r = await deleteEvent(e.id); toast.success(r.message ?? ""); onClose(); router.refresh(); })}>
              <Trash2 />Удалить событие
            </Button>
          ) : null}
        </FieldGroup>
      )}
    </FormDialog>
  );
}
