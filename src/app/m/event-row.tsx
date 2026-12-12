"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { CalendarClock, MapPin, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteEvent, moveEvent } from "@/server/calendar/actions";
import { dayKey, dayTitle, hm } from "./dates";
import { Sheet } from "./sheet";

export type MEvent = {
  id: string; title: string; startAt: string; endAt: string; allDay: boolean;
  clientId: string | null; clientName: string | null; location: string | null; description: string | null;
  /** From an external calendar (changed there, not here). */
  external: boolean;
};

/** A meeting in the leader app: the row opens its card — when and where, move to another time, delete, the client. */
export function EventRow({ e, canEdit, accent }: { e: MEvent; canEdit: boolean; accent?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"view" | "move" | "delete">("view");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => { setOpen(false); setMode("view"); setError(null); }, []);
  const consultation = e.title.startsWith("Консультация");
  const when = e.allDay ? `${dayTitle(dayKey(e.startAt))}, весь день` : `${dayTitle(dayKey(e.startAt))}, ${hm(e.startAt)}–${hm(e.endAt)}`;

  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, okText: string) => start(async () => {
    const r = await fn();
    if (!r.ok) return setError(r.error ?? "Не получилось");
    toast.success(r.message ?? okText);
    close();
    router.refresh();
  });
  const move = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    const date = String(f.get("date") ?? ""), time = e.allDay ? "00:00" : String(f.get("time") ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return setError("Укажите день и время");
    run(() => moveEvent(e.id, new Date(`${date}T${time}:00+03:00`).toISOString()), "Встреча перенесена");
  };

  return (
    <li className="dm-row dm-agenda" data-testid={`m-event-${e.title}`}>
      <span className="dm-row-lead" data-tone={accent || consultation ? "accent" : undefined} aria-hidden>{e.allDay ? "день" : hm(e.startAt)}</span>
      <span className="dm-row-text">
        <button type="button" className="dm-row-hit dm-row-title" onClick={() => setOpen(true)}>{e.title}</button>
        {e.clientName || e.location ? <span className="dm-row-sub">{[e.clientName, e.location].filter(Boolean).join(" · ")}</span> : null}
      </span>
      <span className="dm-row-meta">{e.allDay ? "весь день" : `до ${hm(e.endAt)}`}</span>
      <Sheet open={open} title={mode === "move" ? "Перенести встречу" : e.title} onClose={close}>
        {mode === "move" ? (
          <form className="grid gap-3.5" onSubmit={move}>
            <div className="dm-sheet-row">
              <label className="dm-field"><span>День</span><input className="dm-input" type="date" name="date" defaultValue={dayKey(e.startAt)} required /></label>
              {e.allDay ? null : <label className="dm-field"><span>Начало</span><input className="dm-input" type="time" name="time" defaultValue={hm(e.startAt)} required /></label>}
            </div>
            <p className="dm-hint" style={{ margin: 0 }}>Длительность останется прежней, напоминание придёт к новому времени.</p>
            {error ? <p className="dm-error" role="alert">{error}</p> : null}
            <button type="submit" className="dm-button" data-primary disabled={pending}>Перенести</button>
            <button type="button" className="dm-button" onClick={() => { setMode("view"); setError(null); }}>Отмена</button>
          </form>
        ) : mode === "delete" ? (
          <>
            <p className="dm-note" style={{ margin: 0 }}>Удалить «{e.title}» из календаря?</p>
            {error ? <p className="dm-error" role="alert">{error}</p> : null}
            <button type="button" className="dm-button" data-danger disabled={pending} onClick={() => run(() => deleteEvent(e.id), "Встреча удалена")}>Удалить</button>
            <button type="button" className="dm-button" onClick={() => { setMode("view"); setError(null); }}>Отмена</button>
          </>
        ) : (
          <>
            <div className="dm-facts">
              <p><CalendarClock aria-hidden />{when}</p>
              {e.location ? <p><MapPin aria-hidden />{e.location}</p> : null}
            </div>
            {e.description ? <p className="dm-note" style={{ color: "var(--dm-muted)" }}>{e.description}</p> : null}
            {e.clientId ? <Link className="dm-button" href={`/m/clients/${e.clientId}`} onClick={close}>Открыть клиента{e.clientName ? `: ${e.clientName}` : ""}</Link> : null}
            {canEdit && !e.external ? (
              <div className="dm-sheet-row">
                <button type="button" className="dm-button" onClick={() => setMode("move")}><CalendarClock aria-hidden />Перенести</button>
                {consultation ? null : <button type="button" className="dm-button" data-danger-text onClick={() => setMode("delete")}><Trash2 aria-hidden />Удалить</button>}
              </div>
            ) : e.external ? <p className="dm-hint" style={{ margin: 0 }}>Событие из внешнего календаря — меняется там.</p> : null}
            {consultation && canEdit ? <p className="dm-hint" style={{ margin: 0 }}>Отменить консультацию можно в полной версии: «Консультации».</p> : null}
          </>
        )}
      </Sheet>
    </li>
  );
}
