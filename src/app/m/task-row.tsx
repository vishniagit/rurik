"use client";

import Link from "next/link";
import { LEADER_FOCUS } from "./mode";
import { useRouter } from "next/navigation";
import { useCallback, useRef, useState, useTransition } from "react";
import { Bell, Check, Flag, Hourglass, Lock, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { acceptTaskWork, acknowledgeTask, deleteTask, editTaskBasics, moveTaskTo, nudgeTask, setTaskMeta, toggleTask, type CrmResult } from "@/server/crm-actions";
import { finishTask, sendBack, withPostponeReason } from "@/components/crm/task-actions";
import type { TaskFlow } from "@/lib/task-flow";
import { tgHaptic } from "@/lib/telegram/webapp";
import { addDays, dayKey } from "./dates";
import { IMPORTANCE, type Importance } from "./importance";
import { Sheet } from "./sheet";

export type MTask = {
  id: string; title: string; sub: string; due: { text: string; overdue: boolean }; clientId: string | null; recurring: boolean;
  priority: Importance; personal: boolean;
  /** Only a task I set myself (and that is mine) can become personal. */
  canPersonal: boolean;
  /** Due day (Moscow) and time, for editing. */
  dueDate: string | null; dueTime: string | null;
  /** Name of the person it is assigned to, when that is someone else — «Напомнить» is offered then. */
  delegatedTo: string | null;
  status: "open" | "review" | "done";
  flow: TaskFlow;
};

/** A task in the leader app: the circle finishes it (with «Вернуть»), the title opens importance, «личная» and moves. */
export function TaskRow({ t, canEdit, source, materials }: { t: MTask; canEdit: boolean; source?:string;materials?:string[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const touch = useRef<{x:number;y:number}|null>(null);
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const close = useCallback(() => { setOpen(false); setMode("view"); }, []);

  const finish = () => {
    setDone(true);
    start(async () => {
      const r = await finishTask(t.id, t.title);
      if (!r?.ok) { setDone(false); if (r) toast.error(r.error ?? "Не удалось отметить"); return; }
      tgHaptic("success");
      toast.success(r.message ?? "Задача выполнена", { action: { label: "Вернуть", onClick: () => void toggleTask(t.id, false).then(() => router.refresh()) } });
      setTimeout(() => router.refresh(), 750);
    });
  };
  const act = (fn: () => Promise<CrmResult | null>, fallback: string) => {
    start(async () => {
      const r = await fn();
      if (!r) return;
      (r.ok ? toast.success : toast.error)(r.ok ? r.message ?? fallback : r.error ?? "Не получилось");
      router.refresh();
    });
  };
  const move = (date: string | null, label: string) => {
    close();
    act(async () => {
      const r = await withPostponeReason(t.title, (reason) => moveTaskTo(t.id, date, reason));
      return r && { ...r, message: r.ok ? `Перенесено: ${label}` : r.message };
    }, `Перенесено: ${label}`);
  };
  const today = dayKey(new Date());

  return (
    <li id={"task-"+t.id} className="dm-row" onTouchStart={e=>{
      const p=e.touches[0];
      touch.current=!open && e.touches.length===1 ? {x:p.clientX,y:p.clientY}:null;
    }} onTouchEnd={e=>{
      const p=e.changedTouches[0], from=touch.current;
      touch.current=null;
      if(from && p && from.x-p.clientX>65 && Math.abs(from.y-p.clientY)<32){tgHaptic("success");setOpen(true);}
    }} data-prio={t.priority} data-done={done ? "" : undefined} data-leaving={done ? "" : undefined} data-testid={`m-task-${t.title}`}>
      {canEdit ? (
        t.status === "review" ? (
          // A result waiting for a check: the circle opens it (accept or return), it does not close it blindly.
          <button type="button" className="dm-row-control" onClick={() => setOpen(true)} aria-label={`Проверить: ${t.title}`}>
            <span className="dm-check" data-review=""><Hourglass className="size-3.5" /></span>
          </button>
        ) : (
          <button type="button" className="dm-row-control" onClick={finish} disabled={done} aria-label={`Выполнить: ${t.title}`}>
            <span className="dm-check" data-on={done ? "" : undefined}>{done ? <Check className="size-3.5" strokeWidth={3} /> : null}</span>
          </button>
        )
      ) : null}
      <span className="dm-row-text">
        <button type="button" className="dm-row-hit dm-row-title" onClick={() => setOpen(true)}>
          {t.priority === "high" ? <Flag className="dm-prio-flag" aria-label="Важно" /> : null}{t.title}
        </button>
        {t.sub || t.personal ? (
          <span className="dm-row-sub">
            {t.personal ? <span className="dm-private"><Lock aria-hidden />Личная</span> : null}{t.personal && t.sub ? " · " : ""}{t.sub}
          </span>
        ) : null}
      </span>
      <span className="dm-row-meta" data-tone={t.due.overdue ? "danger" : undefined}>{t.due.text}</span>
      <Sheet open={open} title={mode === "edit" ? "Изменить задачу" : t.title} onClose={close}>
        {mode === "edit" ? (
          <EditTask t={t} onDone={(saved) => { if (saved) { close(); router.refresh(); } else setMode("view"); }} />
        ) : mode === "delete" ? (
          <>
            <p className="dm-note" style={{ margin: 0 }}>Удалить задачу «{t.title}»? Вернуть её будет нельзя.</p>
            <button type="button" className="dm-button" data-danger onClick={() => { close(); act(() => deleteTask(t.id), "Задача удалена"); }}>Удалить</button>
            <button type="button" className="dm-button" onClick={() => setMode("view")}>Отмена</button>
          </>
        ) : (
          <>
            <p className="dm-hint" style={{ margin: 0 }}>{[t.personal ? "Личная — видите только вы" : null, t.sub, t.due.text].filter(Boolean).join(" · ")}</p>
            {source&&<Link className="dm-button" href={"/m?source="+source}>Открыть исходную реплику</Link>}
            {materials?.map((id,n)=><Link key={id} className="dm-button" href={"/m?record="+id}>Связанный материал · {n+1}</Link>)}
            {t.flow.result && t.status !== "open" ? <p className="dm-note"><b>Итог:</b> {t.flow.result}</p> : null}
            {t.flow.reviewNote && t.status === "open" ? <p className="dm-note" style={{ color: "var(--dm-danger)" }}>Возвращена: {t.flow.reviewNote}</p> : null}
            {t.flow.lastReason ? <p className="dm-hint" style={{ margin: 0 }}>Последний перенос: {t.flow.lastReason}</p> : null}
            {t.flow.canAck ? <button type="button" className="dm-button" onClick={() => { close(); act(() => acknowledgeTask(t.id), "Отмечено"); }}>Принял в работу</button> : null}
            {t.status === "review" ? (
              t.flow.canReview ? (
                <div className="dm-sheet-row">
                  <button type="button" className="dm-button" data-primary onClick={() => { close(); act(() => acceptTaskWork(t.id), "Принято"); }}>Принять</button>
                  <button type="button" className="dm-button" onClick={() => { close(); act(() => sendBack(t.id, t.title), "Возвращено"); }}>Вернуть</button>
                </div>
              ) : <p className="dm-hint" style={{ margin: 0 }}>Ждёт проверки того, кто поручил.</p>
            ) : canEdit ? (
              <>
                <div className="dm-group-label">Важность</div>
                <div className="dm-seg" role="group" aria-label="Важность" style={{ margin: 0 }}>
                  {IMPORTANCE.map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={t.priority === k} data-prio={k}
                      onClick={() => { if (k !== t.priority) { close(); act(() => setTaskMeta(t.id, { priority: k }), "Важность изменена"); } }}>{l}</button>
                  ))}
                </div>
                {t.canPersonal || t.personal ? (
                  <label className="dm-switch">
                    <input type="checkbox" checked={t.personal} onChange={(e) => { close(); act(() => setTaskMeta(t.id, { personal: e.target.checked }), "Сохранено"); }} />
                    <span><b>Личная</b><small>Видите только вы — ни команда, ни другие администраторы</small></span>
                  </label>
                ) : null}
                <div className="dm-group-label">Перенести</div>
                <div className="dm-chips" style={{ flexWrap: "wrap", margin: 0 }}>
                  <button type="button" className="dm-chip" onClick={() => move(today, "сегодня")}>Сегодня</button>
                  <button type="button" className="dm-chip" onClick={() => move(addDays(today, 1), "завтра")}>Завтра</button>
                  <button type="button" className="dm-chip" onClick={() => move(addDays(today, 7), "через неделю")}>Через неделю</button>
                  {t.recurring || t.flow.delegated ? null : <button type="button" className="dm-chip" onClick={() => move(null, "без срока")}>Без срока</button>}
                </div>
                <button type="button" className="dm-button" data-primary onClick={() => { close(); finish(); }}>Выполнено</button>
                {t.delegatedTo ? (
                  <button type="button" className="dm-button" onClick={() => { close(); act(() => nudgeTask(t.id), "Напомнили"); }}><Bell aria-hidden />Напомнить: {t.delegatedTo}</button>
                ) : null}
                <div className="dm-sheet-row">
                  <button type="button" className="dm-button" onClick={() => setMode("edit")}><Pencil aria-hidden />Изменить</button>
                  <button type="button" className="dm-button" data-danger-text onClick={() => setMode("delete")}><Trash2 aria-hidden />Удалить</button>
                </div>
              </>
            ) : null}
            {!LEADER_FOCUS && t.clientId ? <Link className="dm-button" href={`/m/clients/${t.clientId}`} onClick={close}>Открыть клиента</Link> : null}
          </>
        )}
      </Sheet>
    </li>
  );
}

/** Title, day and time of a task. */
function EditTask({ t, onDone }: { t: MTask; onDone: (saved: boolean) => void }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const date = String(f.get("date") ?? "") || null;
    const time = String(f.get("time") ?? "") || null;
    start(async () => {
      const r = await withPostponeReason(t.title, (reason) => editTaskBasics(t.id, { title: String(f.get("title") ?? ""), date, time: date ? time : null, reason }));
      if (!r) return;
      if (!r.ok) return setError(r.error ?? "Не удалось сохранить");
      toast.success(r.message ?? "Задача сохранена");
      onDone(true);
    });
  };
  return (
    <form className="grid gap-3.5" onSubmit={submit}>
      <label className="dm-field"><span>Что сделать</span><input className="dm-input" name="title" defaultValue={t.title} required maxLength={300} /></label>
      <div className="dm-sheet-row">
        <label className="dm-field"><span>День</span><input className="dm-input" type="date" name="date" defaultValue={t.dueDate ?? ""} required={t.recurring} /></label>
        <label className="dm-field"><span>Время</span><input className="dm-input" type="time" name="time" defaultValue={t.dueTime ?? ""} /></label>
      </div>
      {t.recurring ? <p className="dm-hint" style={{ margin: 0 }}>Задача повторяется: перенесётся только этот раз, график повторов не изменится.</p> : null}
      {error ? <p className="dm-error" role="alert">{error}</p> : null}
      <button type="submit" className="dm-button" data-primary disabled={pending}>Сохранить</button>
      <button type="button" className="dm-button" onClick={() => onDone(false)}>Отмена</button>
    </form>
  );
}
