"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { CheckCheck, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TaskFormDialog } from "@/components/crm/task-form";
import { TaskItem, type TaskRow } from "@/components/crm/task-item";
import { TasksBoard } from "./tasks-board";
import { cn } from "@/lib/utils";
import { saveTask } from "@/server/crm-actions";

const TABS = [
  ["board", "Неделя"], ["today", "Сегодня"], ["overdue", "Просрочено"], ["upcoming", "Предстоящие"], ["nodate", "Без срока"], ["review", "На проверке"], ["done", "Готово"], ["all", "Все открытые"],
] as const;

export function TasksView({ rows, view, who, counts, users, clients, canEdit = true, focused = false }: {
  rows: TaskRow[]; view: string; who: string; counts: { today: number; overdue: number; review: number }; canEdit?: boolean;
  focused?: boolean;
  users: { id: string; name: string }[]; clients: { id: string; name: string }[];
}) {
  const router = useRouter();
  const params = useSearchParams();
  const [editing, setEditing] = useState<TaskRow | "new" | null>(params.get("new") === "1" ? "new" : null);
  const [pending, start] = useTransition();
  const quick = useRef<HTMLInputElement>(null);
  const go = (v: string, w = who) => {
    const p = new URLSearchParams();
    if (v !== "today") p.set("view", v);
    if (w !== "me") p.set("who", w);
    router.replace(`/tasks${p.size ? `?${p}` : ""}`, { scroll: false });
  };
  const quickAdd = () => {
    const title = quick.current?.value.trim();
    if (!title) return;
    const fd = new FormData();
    fd.set("title", title);
    if (view === "today" || view === "overdue" || view === "board") {
      fd.set("dueDate", new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date()));
    }
    start(async () => {
      const r = await saveTask(null, fd);
      if (r.ok) { if (quick.current) quick.current.value = ""; router.refresh(); } else toast.error("Не удалось создать задачу");
    });
  };

  return (
    <>
      {focused ? <Button asChild variant="outline" className="self-start"><Link href="/tasks">К списку задач</Link></Button> : (
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <nav aria-label="Списки задач" className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
          {TABS.map(([v, l]) => (
            <button key={v} type="button" aria-current={view === v ? "page" : undefined} onClick={() => go(v)}
              className={cn("flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition-colors", view === v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
              {l}
              {v === "today" && counts.today ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground tabular">{counts.today}</span> : null}
              {v === "overdue" && counts.overdue ? <span className="rounded-full bg-destructive px-1.5 text-[11px] text-white tabular">{counts.overdue}</span> : null}
              {v === "review" && counts.review ? <span className="rounded-full bg-primary px-1.5 text-[11px] text-primary-foreground tabular">{counts.review}</span> : null}
            </button>
          ))}
        </nav>
        <Select value={who} onValueChange={(w) => go(view, w)}>
          <SelectTrigger aria-label="Чьи задачи" className="h-9 w-auto sm:ml-auto"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="me">Мои</SelectItem>
            <SelectItem value="all">Вся команда</SelectItem>
            {users.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>)}

      <Card className="gap-0 p-2">
        {!focused && canEdit && <div className="flex items-center gap-2 px-2 pb-2">
          <Plus className="size-5 text-muted-foreground" />
          <Input ref={quick} placeholder={view === "today" ? "Быстрая задача на сегодня — Enter" : "Быстрая задача — Enter"} aria-label="Быстрая задача"
            className="border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent" disabled={pending}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); quickAdd(); } }} />
          <Button size="sm" variant="ghost" onClick={() => setEditing("new")}>Подробнее</Button>
        </div>}
        {view === "board" ? null : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 border-t py-12 text-center text-sm text-muted-foreground">
            <CheckCheck className="size-8 text-success" />
            {focused ? "Поручение недоступно" : view === "done" ? "Выполненных задач нет" : view === "overdue" ? "Просроченных задач нет — отлично!" : view === "review" ? "На проверке ничего нет: здесь появятся выполненные поручения — ваши и те, что ждут вашей проверки" : "Здесь пусто"}
          </div>
        ) : (
          <div className="ry-stagger grid gap-0.5 border-t pt-1">{rows.map((t) => <TaskItem key={t.id} t={t} onEdit={setEditing} />)}</div>
        )}
      </Card>
      {view === "board" ? <TasksBoard rows={rows} canEdit={canEdit} onEdit={setEditing} /> : null}

      <TaskFormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} initial={editing === "new" ? null : editing} clients={clients} users={users} />
    </>
  );
}
