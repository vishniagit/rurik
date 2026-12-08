"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { Check } from "lucide-react";
import { toast } from "sonner";
import { moveTaskTo, toggleTask } from "@/server/crm-actions";
import { addDays, dayKey } from "./dates";
import { Sheet } from "./sheet";

export type MTask = {
  id: string; title: string; sub: string; due: { text: string; overdue: boolean }; clientId: string | null; recurring: boolean;
};

/** A task in the leader app: the circle finishes it (with «Вернуть»), the title opens «перенести / клиент». */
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
  const move = (date: string | null, label: string) => {
    setOpen(false);
    start(async () => {
      const r = await moveTaskTo(t.id, date);
      (r.ok ? toast.success : toast.error)(r.ok ? `Перенесено: ${label}` : r.error ?? "Не получилось");
      router.refresh();
    });
  };
  const today = dayKey(new Date());

  return (
    <li className="dm-row" data-done={done ? "" : undefined} data-leaving={done ? "" : undefined} data-testid={`m-task-${t.title}`}>
      {canEdit ? (
        <button type="button" className="dm-row-control" onClick={finish} disabled={done} aria-label={`Выполнить: ${t.title}`}>
          <span className="dm-check" data-on={done ? "" : undefined}>{done ? <Check className="size-3.5" strokeWidth={3} /> : null}</span>
        </button>
      ) : null}
      <span className="dm-row-text">
        <button type="button" className="dm-row-hit dm-row-title" onClick={() => setOpen(true)}>{t.title}</button>
        {t.sub ? <span className="dm-row-sub">{t.sub}</span> : null}
      </span>
      <span className="dm-row-meta" data-tone={t.due.overdue ? "danger" : undefined}>{t.due.text}</span>
      <Sheet open={open} title={t.title} onClose={close}>
        <p className="dm-hint" style={{ margin: 0 }}>{[t.sub, t.due.text].filter(Boolean).join(" · ")}</p>
        {canEdit ? (
          <>
            <div className="dm-group-label">Перенести</div>
            <div className="dm-chips" style={{ flexWrap: "wrap" }}>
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
