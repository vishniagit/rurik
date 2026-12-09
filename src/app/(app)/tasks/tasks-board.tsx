"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { CalendarClock, Circle, CircleCheck, Flag, GripVertical, Lock, Repeat } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { moveTaskTo, toggleTask } from "@/server/crm-actions";
import { finishTask, withPostponeReason } from "@/components/crm/task-actions";
import type { TaskRow } from "@/components/crm/task-item";

const TZ = "Europe/Moscow";
const dayKey = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(d);
const addDays = (key: string, n: number) => {
  const d = new Date(`${key}T12:00:00+03:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return dayKey(d);
};
const timeOf = (iso: string) => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

type Col = { id: string; title: string; sub?: string; date: string | null | undefined; tone?: "bad" | "today" };

/**
 * Week planner: overdue, the next seven days, later, without a date. Drag a card to another column to move its due
 * date (the time of day stays); tick the circle to finish it. Observers only look.
 */
export function TasksBoard({ rows, canEdit, onEdit }: { rows: TaskRow[]; canEdit: boolean; onEdit: (t: TaskRow) => void }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [moved, setMoved] = useState<Record<string, string | null>>({});
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [prevRows, setPrevRows] = useState(rows);
  if (prevRows !== rows) {
    setPrevRows(rows);
    setMoved({});
    setDoneIds([]);
  }

  const today = dayKey(new Date());
  const cols: Col[] = useMemo(() => {
    const fmt = (key: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, ...opts }).format(new Date(`${key}T12:00:00+03:00`));
    const days = Array.from({ length: 7 }, (_, i) => {
      const key = addDays(today, i);
      const title = i === 0 ? "Сегодня" : i === 1 ? "Завтра" : fmt(key, { weekday: "long" });
      return { id: `d:${key}`, title: title[0].toUpperCase() + title.slice(1), sub: fmt(key, { day: "numeric", month: "short" }), date: key, tone: i === 0 ? ("today" as const) : undefined };
    });
    return [
      { id: "overdue", title: "Просрочено", date: undefined, tone: "bad" },
      ...days,
      { id: "later", title: "Позже", sub: "через неделю и дальше", date: addDays(today, 7) },
      { id: "nodate", title: "Без срока", date: null },
    ];
  }, [today]);

  const dueKey = (t: TaskRow) => (t.id in moved ? moved[t.id] : t.dueAt ? dayKey(new Date(t.dueAt)) : null);
  const colOf = (t: TaskRow) => {
    const k = dueKey(t);
    if (k === null) return "nodate";
    if (k < today) return "overdue";
    if (k > addDays(today, 6)) return "later";
    return `d:${k}`;
  };
  const byCol = useMemo(() => {
    const m = new Map<string, TaskRow[]>(cols.map((c) => [c.id, []]));
    for (const t of rows) if (t.status === "open") m.get(colOf(t))?.push(t);
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, moved, cols]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor),
  );

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const id = String(e.active.id);
    const col = cols.find((c) => c.id === e.over?.id);
    const t = rows.find((r) => r.id === id);
    if (!col || !t || col.date === undefined || colOf(t) === col.id) return;
    if (col.date === null && t.recurrence) return void toast.error("У повторяющейся задачи должен быть срок");
    setMoved((m) => ({ ...m, [id]: col.date ?? null }));
    start(async () => {
      const r = (await withPostponeReason(t.title, (reason) => moveTaskTo(id, col.date ?? null, reason))) ?? { ok: false, error: "Перенос отменён" };
      if (!r.ok) {
        setMoved((m) => { const n = { ...m }; delete n[id]; return n; });
        toast.error(r.error ?? "Не удалось перенести");
      } else {
        // Back to the old date — not for a recurring task (moving it already made the next one in the series).
        const back = t.dueAt ? dayKey(new Date(t.dueAt)) : null;
        toast.success(r.message ?? "Перенесено", t.recurrence ? undefined : {
          action: { label: "Вернуть", onClick: () => void (async () => {
            setMoved((m) => ({ ...m, [id]: back }));
            const r2 = await moveTaskTo(id, back);
            if (r2.ok) toast.success("Срок возвращён"); else toast.error(r2.error ?? "Не получилось вернуть");
            router.refresh();
          })() }, duration: 8000,
        });
      }
      router.refresh();
    });
  };

  const complete = (t: TaskRow) => {
    setDoneIds((d) => [...d, t.id]);
    start(async () => {
      const r = await finishTask(t.id, t.title);
      if (!r?.ok) { setDoneIds((d) => d.filter((x) => x !== t.id)); if (r) toast.error(r.error ?? "Не удалось отметить"); return; }
      toast.success(r.message ?? "Задача выполнена", { action: { label: "Вернуть", onClick: () => void toggleTask(t.id, false).then(() => router.refresh()) } });
      setTimeout(() => router.refresh(), 800);
    });
  };

  const active = activeId ? rows.find((r) => r.id === activeId) : null;
  return (
    <DndContext id="tasks-board" sensors={sensors} collisionDetection={pointerWithin} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-4" data-testid="tasks-board">
        {cols.map((c) => {
          const list = byCol.get(c.id) ?? [];
          // Nothing overdue — no column for it (it only takes cards out, never in).
          if (c.id === "overdue" && !list.length) return null;
          return (
            <Column key={c.id} col={c} count={list.length} droppable={canEdit && c.date !== undefined} dragging={!!activeId}>
              {list.map((t) => (
                <Card key={t.id} t={t} canEdit={canEdit} done={doneIds.includes(t.id)} onEdit={() => onEdit(t)} onDone={() => complete(t)} />
              ))}
            </Column>
          );
        })}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: "cubic-bezier(0.2, 0.7, 0.2, 1)" }}>
        {active ? <CardBody t={active} lifted /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function Column({ col, count, droppable, dragging, children }: { col: Col; count: number; droppable: boolean; dragging: boolean; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: col.id, disabled: !droppable });
  return (
    <section ref={setNodeRef} aria-label={`${col.title}: ${count}`} data-testid={`tasks-col-${col.id}`}
      className={cn("flex w-[80vw] shrink-0 snap-start flex-col rounded-xl border bg-muted/30 transition-colors sm:w-64", isOver && "ry-drop-target", dragging && droppable && !isOver && "border-dashed")}>
      <header className="flex items-baseline gap-2 px-3 pt-2.5 pb-2">
        <h3 className={cn("text-sm font-semibold", col.tone === "bad" && count ? "text-destructive" : col.tone === "today" ? "text-primary" : "")}>{col.title}</h3>
        {col.sub ? <span className="truncate text-xs text-muted-foreground">{col.sub}</span> : null}
        <span className="ml-auto text-xs text-muted-foreground tabular">{count}</span>
      </header>
      <div className="ry-stagger grid min-h-16 content-start gap-2 px-2 pb-2">{children}</div>
    </section>
  );
}

function Card({ t, canEdit, done, onEdit, onDone }: { t: TaskRow; canEdit: boolean; done: boolean; onEdit: () => void; onDone: () => void }) {
  const draggable = canEdit && !done;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: t.id, disabled: !draggable });
  // Mouse and finger: the whole card (a click still clicks — a drag starts only after moving). Keyboard: the grip only.
  const { onKeyDown, ...pointer } = (listeners ?? {}) as Record<string, (e: unknown) => void>;
  return (
    <div ref={setNodeRef} {...(draggable ? pointer : {})} className={cn(draggable && "cursor-grab active:cursor-grabbing", isDragging && "ry-dragging", done && "ry-fold")} data-testid={`board-task-${t.title}`}>
      <CardBody t={t} done={done} onEdit={onEdit} onDone={canEdit ? onDone : undefined} handle={draggable ? { ...attributes, onKeyDown } : undefined} />
    </div>
  );
}

function CardBody({ t, done, onEdit, onDone, handle, lifted }: {
  t: TaskRow; done?: boolean; onEdit?: () => void; onDone?: () => void; handle?: Record<string, unknown>; lifted?: boolean;
}) {
  return (
    <div className={cn("group flex items-start gap-2 rounded-lg bg-card p-2.5 text-sm shadow-[var(--shadow-hairline)] transition-shadow", lifted && "rotate-1 shadow-lg ring-1 ring-primary/30", !lifted && "hover:shadow-md")}>
      {onDone ? (
        <button type="button" onClick={onDone} disabled={done} aria-label={`Выполнить: ${t.title}`}
          className={cn("mt-0.5 shrink-0 rounded-full text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring", done && "ry-pop text-success")}>
          {done ? <CircleCheck className="size-[18px]" /> : <Circle className="size-[18px]" />}
        </button>
      ) : <Circle className="mt-0.5 size-[18px] shrink-0 text-muted-foreground" aria-hidden />}
      {/* As in TaskItem: the title button covers the block, the client link sits above it, not inside. */}
      <div className="relative min-w-0 flex-1">
        <button type="button" onClick={onEdit} className="block w-full text-left outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline">
          <span className={cn("block leading-snug", done && "text-muted-foreground line-through")}>{t.title}</span>
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
          {t.dueAt && t.dueHasTime ? <span className="inline-flex items-center gap-0.5"><CalendarClock className="size-3" />{timeOf(t.dueAt)}</span> : null}
          {t.recurrence ? <Repeat className="size-3" aria-label="Повторяется" /> : null}
          {t.priority === "high" ? <span className="inline-flex items-center gap-0.5 text-destructive"><Flag className="size-3" />Важно</span> : null}
          {t.isPrivate ? <Lock className="size-3" aria-label="Личная — видите только вы" /> : null}
          {t.clientName && t.clientId ? <Link href={`/clients/${t.clientId}`} onPointerDown={(e) => e.stopPropagation()} className="relative z-10 truncate hover:text-foreground hover:underline">{t.clientName}</Link> : null}
        </div>
      </div>
      {handle ? (
        <button type="button" {...handle} aria-label={`Перетащить: ${t.title}`} className="-mr-1 cursor-grab touch-none rounded p-0.5 text-muted-foreground/60 opacity-0 outline-none group-hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing max-sm:opacity-100">
          <GripVertical className="size-4" />
        </button>
      ) : null}
    </div>
  );
}
