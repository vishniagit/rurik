"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Circle, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { finishTask } from "@/components/crm/task-actions";
import { cn } from "@/lib/utils";

/** A task on «Сводка»: the circle completes it, the title opens the client (or the task list). */
export function TaskRow({ id, title, href, clientName, due, canEdit }: {
  id: string; title: string; href: string; clientName: string | null; due: { label: string; overdue: boolean } | null; canEdit: boolean;
}) {
  const router = useRouter();
  const [done, setDone] = useState(false);
  const [pending, start] = useTransition();
  const complete = () => start(async () => {
    setDone(true);
    const r = await finishTask(id, title);
    if (!r?.ok) { setDone(false); if (r) toast.error(r.error ?? "Не удалось отметить"); return; }
    toast.success(r.message ?? "Задача выполнена");
    router.refresh();
  });
  return (
    <div className="flex min-w-0 items-center gap-1 rounded-md pr-2 hover:bg-muted/60">
      {canEdit ? (
        <button type="button" onClick={complete} disabled={pending || done} aria-label={`Выполнить: ${title}`} title="Отметить выполненной"
          className="grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:text-primary focus-visible:ring-2 focus-visible:ring-ring">
          {done ? <CircleCheck className="size-4 text-primary" /> : <Circle className="size-4" />}
        </button>
      ) : <span className="grid size-9 shrink-0 place-items-center text-muted-foreground"><Circle className="size-4" /></span>}
      <Link href={href} className="flex min-w-0 flex-1 items-center gap-3 py-1.5 outline-none focus-visible:underline">
        <span className={cn("min-w-0 flex-1 truncate text-sm", done && "text-muted-foreground line-through")}>{title}</span>
        {clientName ? <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:inline">{clientName}</span> : null}
        {due ? <span className={due.overdue ? "shrink-0 text-xs font-medium text-destructive" : "shrink-0 text-xs text-muted-foreground tabular"}>{due.label}</span> : null}
      </Link>
    </div>
  );
}
