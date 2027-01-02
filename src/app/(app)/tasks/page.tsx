import type { Metadata } from "next";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { flowOf } from "@/lib/task-flow";
import { activeUsers, assignedTask, clientOptions, listTasks, taskCounts, type TaskView } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { TasksView } from "./tasks-view";

export const metadata: Metadata = { title: "Задачи" };
const VIEWS = ["board", "today", "overdue", "upcoming", "nodate", "review", "done", "all"] as const;

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const me = await requireUser();
  const sp = await searchParams;
  const focused = sp.task !== undefined;
  const id = z.uuid().safeParse(sp.task);
  const view = !focused && (VIEWS as readonly string[]).includes(sp.view as string) ? (sp.view as (typeof VIEWS)[number]) : "today";
  const who = typeof sp.who === "string" ? sp.who : "me";
  const [rows, counts, users, clients] = await Promise.all([
    focused ? (id.success ? assignedTask(id.data, me) : [])
      : listTasks(view === "board" ? "all" : (view as TaskView), who, me.id),
    focused ? { today: 0, overdue: 0, review: 0 } : taskCounts(me.id), activeUsers(), clientOptions(),
  ]);
  return (
    <div className={view === "board" ? "flex w-full flex-col gap-5" : "mx-auto flex w-full max-w-4xl flex-col gap-5"}>
      <PageHeader title="Задачи" description={focused ? "Поручение из уведомления" : "Мои задачи и задачи команды со сроками"} />
      <TasksView
        view={view} who={who} counts={counts} users={users} clients={clients} canEdit={me.role !== "observer"} focused={focused}
        rows={rows.map(({ task: t, assigneeName, clientName }) => ({
          id: t.id, title: t.title, description: t.description, dueAt: t.dueAt?.toISOString() ?? null, dueHasTime: t.dueHasTime,
          priority: t.priority, status: t.status, assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, recurrence: t.recurrence, isPrivate: t.isPrivate, assigneeName, clientName,
          flow: flowOf(t, me.id, me.role === "admin"),
        }))}
      />
    </div>
  );
}
