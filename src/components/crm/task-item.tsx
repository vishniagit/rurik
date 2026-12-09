"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useOptimistic, useTransition } from "react";
import { CalendarClock, CalendarX2, CornerUpLeft, Flag, Hourglass, Lock, MoreHorizontal, Pencil, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";
import { acceptTaskWork, acknowledgeTask, deleteTask, toggleTask, type CrmResult } from "@/server/crm-actions";
import { timesRu, type TaskFlow } from "@/lib/task-flow";
import { finishTask, sendBack } from "./task-actions";
import type { TaskInitial } from "./task-form";

export type TaskRow = TaskInitial & {
  status: "open" | "review" | "done"; assigneeName: string | null; clientName: string | null;
  /** Delegation state for the viewer (result, review, «Принял», postponements). */
  flow?: TaskFlow;
};

export function TaskItem({ t, onEdit, showClient = true }: { t: TaskRow; onEdit: (t: TaskRow) => void; showClient?: boolean }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [done, setDone] = useOptimistic(t.status !== "open");
  const due = t.dueAt ? formatDue(t.dueAt, t.dueHasTime) : null;
  const f = t.flow;
  const report = (r: CrmResult | null) => {
    if (!r) return;
    if (r.ok) { if (r.message) toast.success(r.message); } else toast.error(r.error ?? "Не получилось");
    router.refresh();
  };
  return (
    <div data-testid={`task-${t.title}`} className="group flex items-start gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/50">
      <Checkbox
        className={cn("mt-0.5 size-5 rounded-full", done && "ry-pop")}
        checked={done}
        aria-label={done ? `Вернуть в работу: ${t.title}` : `Выполнить: ${t.title}`}
        onCheckedChange={(v) => start(async () => {
          setDone(v === true);
          report(v === true ? await finishTask(t.id, t.title) : await toggleTask(t.id, false));
        })}
      />
      {/* The title button covers the whole text block (::after); the client link sits above it — never inside a button. */}
      <div className="relative min-w-0 flex-1">
        <button type="button" onClick={() => onEdit(t)} className="block w-full text-left outline-none after:absolute after:inset-0 after:rounded-lg after:content-[''] focus-visible:after:ring-2 focus-visible:after:ring-ring">
          <span className={cn("block text-sm leading-snug", done && "text-muted-foreground line-through")}>{t.title}</span>
        </button>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {due ? (
            <span className={cn("inline-flex items-center gap-1", !done && due.overdue && "font-medium text-destructive", !done && due.today && !due.overdue && "font-medium text-primary")}>
              <CalendarClock className="size-3.5" />{due.label}
            </span>
          ) : null}
          {t.recurrence ? <span className="inline-flex items-center gap-1"><Repeat className="size-3.5" />{{ daily: "каждый день", weekdays: "по будням", weekly: "еженедельно", monthly: "ежемесячно" }[t.recurrence]}</span> : null}
          {t.priority === "high" ? <span className="inline-flex items-center gap-1 text-destructive"><Flag className="size-3.5" />Важно</span> : null}
          {t.isPrivate ? <span className="inline-flex items-center gap-1" title="Видите только вы"><Lock className="size-3.5" />Личная</span> : null}
          {showClient && t.clientName && t.clientId ? (
            <Link href={`/clients/${t.clientId}`} className="relative z-10 truncate hover:text-foreground hover:underline">{t.clientName}</Link>
          ) : null}
          {t.assigneeName ? <span className="truncate">{t.assigneeName}</span> : null}
          {t.status === "review" ? <span className="inline-flex items-center gap-1 font-medium text-amber-700 dark:text-amber-400"><Hourglass className="size-3.5" />На проверке</span> : null}
          {f?.needsAck ? <span className="inline-flex items-center gap-1" title="Исполнитель ещё не нажал «Принял»">Не принята</span> : null}
          {f?.postponed ? <span className="inline-flex items-center gap-1" title={f.lastReason ? `Последняя причина: ${f.lastReason}` : undefined}><CalendarX2 className="size-3.5" />Перенесена {timesRu(f.postponed)}</span> : null}
        </div>
        {f?.result && t.status !== "open" ? <p className="mt-1 text-xs text-foreground/80"><span className="text-muted-foreground">Итог:</span> {f.result}</p> : null}
        {f?.reviewNote && t.status === "open" ? <p className="mt-1 flex items-start gap-1 text-xs text-destructive"><CornerUpLeft className="mt-0.5 size-3.5 shrink-0" />Возвращена: {f.reviewNote}</p> : null}
        {f?.canAck || f?.canReview ? (
          <div className="relative z-10 mt-2 flex flex-wrap gap-2">
            {f.canAck ? <Button size="sm" variant="outline" onClick={() => start(async () => report(await acknowledgeTask(t.id)))}>Принял</Button> : null}
            {f.canReview ? (
              <>
                <Button size="sm" onClick={() => start(async () => report(await acceptTaskWork(t.id)))}>Принять</Button>
                <Button size="sm" variant="outline" onClick={() => start(async () => report(await sendBack(t.id, t.title)))}>Вернуть на доработку</Button>
              </>
            ) : null}
          </div>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" className="opacity-60 group-hover:opacity-100" aria-label={`Действия: ${t.title}`}><MoreHorizontal /></Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onEdit(t)}><Pencil />Изменить</DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => start(async () => { const r = await deleteTask(t.id); if (r.message) toast.success(r.message); })}><Trash2 />Удалить</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
