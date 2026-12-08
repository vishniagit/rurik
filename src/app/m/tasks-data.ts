import "server-only";
import { listTasks } from "@/server/crm";
import { dueBucket, dueLabel } from "./dates";
import type { MTask } from "./task-row";

type Row = Awaited<ReturnType<typeof listTasks>>[number];

/** Tasks for the leader app, through the scoped list query. «Я поручил»: made by me, assigned to someone else. */
export async function leaderTasks(meId: string, seg: "mine" | "delegated" | "team") {
  const rows = await listTasks("all", seg === "mine" ? "me" : "all", meId);
  return seg === "delegated" ? rows.filter((r) => r.task.createdBy === meId && r.task.assigneeId && r.task.assigneeId !== meId) : rows;
}

export function toMTask(r: Row, today: string, withAssignee: boolean): MTask {
  const t = r.task;
  return {
    id: t.id, title: t.title, clientId: t.clientId, recurring: !!t.recurrence,
    sub: [withAssignee ? r.assigneeName : null, r.clientName].filter(Boolean).join(" · "),
    due: dueLabel(t.dueAt, t.dueHasTime, today),
  };
}

export const BUCKETS = [
  { id: "overdue", label: "Просрочено" }, { id: "today", label: "Сегодня" }, { id: "tomorrow", label: "Завтра" },
  { id: "later", label: "Позже" }, { id: "none", label: "Без срока" },
] as const;

export function byBucket(rows: Row[], today: string) {
  const m = new Map<string, Row[]>(BUCKETS.map((b) => [b.id, []]));
  for (const r of rows) m.get(dueBucket(r.task.dueAt, today))!.push(r);
  return m;
}
