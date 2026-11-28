import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, clientOptions, listTasks, taskCounts, type TaskView } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { TasksView } from "./tasks-view";

export const metadata: Metadata = { title: "Задачи" };
const VIEWS: TaskView[] = ["today", "overdue", "upcoming", "nodate", "done", "all"];

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const me = await requireUser();
  const sp = await searchParams;
  const view = (VIEWS.includes(sp.view as TaskView) ? sp.view : "today") as TaskView;
  const who = typeof sp.who === "string" ? sp.who : "me";
  const [rows, counts, users, clients] = await Promise.all([listTasks(view, who, me.id), taskCounts(me.id), activeUsers(), clientOptions()]);
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-5">
      <PageHeader title="Задачи" description="Мои задачи и задачи команды со сроками" />
      <TasksView
        view={view} who={who} counts={counts} users={users} clients={clients}
        rows={rows.map(({ task: t, assigneeName, clientName }) => ({
          id: t.id, title: t.title, description: t.description, dueAt: t.dueAt?.toISOString() ?? null, dueHasTime: t.dueHasTime,
          priority: t.priority, status: t.status, assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, recurrence: t.recurrence, assigneeName, clientName,
        }))}
      />
    </div>
  );
}
