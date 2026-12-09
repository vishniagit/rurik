"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Check, Flag, Lock } from "lucide-react";
import { toast } from "sonner";
import { moveTaskTo, setTaskMeta, toggleTask } from "@/server/crm-actions";
import { addDays, dayKey } from "./dates";
import { IMPORTANCE, type Importance } from "./importance";
import { Sheet } from "./sheet";

export type MTask = {
  id: string; title: string; sub: string; due: { text: string; overdue: boolean }; clientId: string | null; recurring: boolean;
  priority: Importance; personal: boolean;
  /** Only a task I set myself (and that is mine) can become personal. */
  canPersonal: boolean;
};

/** A task in the leader app: the circle finishes it (with «Вернуть»), the title opens importance, «личная» and moves. */
export function TaskRow({ t, canEdit }: { t: MTask; canEdit: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [done, setDone] = useState(false);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);

  const finish = () => {
    setDone(true);
    start(async () => {
      const r = await toggleTask(t.id, true);
      if (!r.ok) { setDone(false); toast.error(r.error ?? "Не удалось отметить"); return; }
      toast.success("Задача выполнена", { action: { label: "Вернуть", onClick: () => void toggleTask(t.id, false).then(() => router.refresh()) } });
      setTimeout(() => router.refresh(), 750);
    });
  };
  const act = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>, fallback: string) => {
    start(async () => {
      const r = await fn();
      (r.ok ? toast.success : toast.error)(r.ok ? r.message ?? fallback : r.error ?? "Не получилось");
      router.refresh();
    });
  };
  const move = (date: string | null, label: string) => { setOpen(false); act(async () => { const r = await moveTaskTo(t.id, date); return { ...r, message: `Перенесено: ${label}` }; }, `Перенесено: ${label}`); };
  const today = dayKey(new Date());

  return (
    <li className="dm-row" data-prio={t.priority} data-done={done ? "" : undefined} data-leaving={done ? "" : undefined} data-testid={`m-task-${t.title}`}>
      {canEdit ? (
        <button type="button" className="dm-row-control" onClick={finish} disabled={done} aria-label={`Выполнить: ${t.title}`}>
          <span className="dm-check" data-on={done ? "" : undefined}>{done ? <Check className="size-3.5" strokeWidth={3} /> : null}</span>
        </button>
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
      <Sheet open={open} title={t.title} onClose={close}>
        <p className="dm-hint" style={{ margin: 0 }}>{[t.personal ? "Личная — видите только вы" : null, t.sub, t.due.text].filter(Boolean).join(" · ")}</p>
        {canEdit ? (
          <>
            <div className="dm-group-label">Важность</div>
            <div className="dm-seg" role="group" aria-label="Важность" style={{ margin: 0 }}>
              {IMPORTANCE.map(([k, l]) => (
                <button key={k} type="button" aria-pressed={t.priority === k} data-prio={k}
                  onClick={() => { if (k !== t.priority) { setOpen(false); act(() => setTaskMeta(t.id, { priority: k }), "Важность изменена"); } }}>{l}</button>
              ))}
            </div>
            {t.canPersonal || t.personal ? (
              <label className="dm-switch">
                <input type="checkbox" checked={t.personal} onChange={(e) => { setOpen(false); act(() => setTaskMeta(t.id, { personal: e.target.checked }), "Сохранено"); }} />
                <span><b>Личная</b><small>Видите только вы — ни команда, ни другие администраторы</small></span>
              </label>
            ) : null}
            <div className="dm-group-label">Перенести</div>
            <div className="dm-chips" style={{ flexWrap: "wrap", margin: 0 }}>
              <button type="button" className="dm-chip" onClick={() => move(today, "сегодня")}>Сегодня</button>
              <button type="button" className="dm-chip" onClick={() => move(addDays(today, 1), "завтра")}>Завтра</button>
              <button type="button" className="dm-chip" onClick={() => move(addDays(today, 7), "через неделю")}>Через неделю</button>
              {t.recurring ? null : <button type="button" className="dm-chip" onClick={() => move(null, "без срока")}>Без срока</button>}
            </div>
            <button type="button" className="dm-button" data-primary onClick={() => { setOpen(false); finish(); }}>Выполнено</button>
          </>
        ) : null}
        {t.clientId ? <Link className="dm-button" href={`/m/clients/${t.clientId}`} onClick={close}>Открыть клиента</Link> : null}
      </Sheet>
    </li>
  );
}
