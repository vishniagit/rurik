"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { CalendarClock, Flag, MoreHorizontal, Pencil, Repeat, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";
import { deleteTask, toggleTask } from "@/server/crm-actions";
import type { TaskInitial } from "./task-form";

export type TaskRow = TaskInitial & { status: "open" | "done"; assigneeName: string | null; clientName: string | null };

export function TaskItem({ t, onEdit, showClient = true }: { t: TaskRow; onEdit: (t: TaskRow) => void; showClient?: boolean }) {
  const [, start] = useTransition();
  const [done, setDone] = useOptimistic(t.status === "done");
  const due = t.dueAt ? formatDue(t.dueAt, t.dueHasTime) : null;
  return (
    <div data-testid={`task-${t.title}`} className="group flex items-start gap-3 rounded-xl px-2 py-2.5 transition-colors hover:bg-muted/50">
      <Checkbox
        className={cn("mt-0.5 size-5 rounded-full", done && "ry-pop")}
        checked={done}
        aria-label={done ? `Вернуть в работу: ${t.title}` : `Выполнить: ${t.title}`}
        onCheckedChange={(v) => start(async () => { setDone(v === true); await toggleTask(t.id, v === true); })}
      />
      <button type="button" onClick={() => onEdit(t)} className="min-w-0 flex-1 text-left">
        <div className={cn("text-sm leading-snug", done && "text-muted-foreground line-through")}>{t.title}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
          {due ? (
            <span className={cn("inline-flex items-center gap-1", !done && due.overdue && "font-medium text-destructive", !done && due.today && !due.overdue && "font-medium text-primary")}>
              <CalendarClock className="size-3.5" />{due.label}
            </span>
          ) : null}
          {t.recurrence ? <span className="inline-flex items-center gap-1"><Repeat className="size-3.5" />{{ daily: "каждый день", weekdays: "по будням", weekly: "еженедельно", monthly: "ежемесячно" }[t.recurrence]}</span> : null}
          {t.priority === "high" ? <span className="inline-flex items-center gap-1 text-destructive"><Flag className="size-3.5" />Важно</span> : null}
          {showClient && t.clientName && t.clientId ? (
            <Link href={`/clients/${t.clientId}`} onClick={(e) => e.stopPropagation()} className="truncate hover:text-foreground hover:underline">{t.clientName}</Link>
          ) : null}
          {t.assigneeName ? <span className="truncate">{t.assigneeName}</span> : null}
        </div>
      </button>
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
