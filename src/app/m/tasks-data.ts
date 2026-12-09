import "server-only";
import { listTasks } from "@/server/crm";
import { dueBucket, dueLabel } from "./dates";
import { importanceRank, type Importance } from "./importance";
import type { MTask } from "./task-row";

type Row = Awaited<ReturnType<typeof listTasks>>[number];
export type Seg = "mine" | "personal" | "delegated" | "team";

/**
 * Tasks for the leader app, through the scoped list query (personal tasks of others never come back from it).
 * «Я поручил»: made by me, assigned to someone else. «Личные»: my personal ones.
 */
export async function leaderTasks(meId: string, seg: Seg) {
  const rows = await listTasks("all", seg === "mine" || seg === "personal" ? "me" : "all", meId);
  if (seg === "personal") return rows.filter((r) => r.task.isPrivate);
  if (seg === "delegated") return rows.filter((r) => r.task.createdBy === meId && r.task.assigneeId && r.task.assigneeId !== meId);
  return rows;
}

export function toMTask(r: Row, today: string, withAssignee: boolean, meId: string): MTask {
  const t = r.task;
  return {
    id: t.id, title: t.title, clientId: t.clientId, recurring: !!t.recurrence,
    sub: [withAssignee && !t.isPrivate ? r.assigneeName : null, r.clientName].filter(Boolean).join(" · "),
    due: dueLabel(t.dueAt, t.dueHasTime, today),
    priority: t.priority as Importance, personal: t.isPrivate,
    canPersonal: t.createdBy === meId && t.assigneeId === meId,
  };
}

export const BUCKETS = [
  { id: "overdue", label: "Просрочено" }, { id: "today", label: "Сегодня" }, { id: "tomorrow", label: "Завтра" },
  { id: "later", label: "Позже" }, { id: "none", label: "Без срока" },
] as const;

/** Within a day: важные first, «потом» last; then by time. */
export const byImportance = (a: Row, b: Row) =>
  importanceRank(a.task.priority) - importanceRank(b.task.priority) || +(a.task.dueAt ?? 0) - +(b.task.dueAt ?? 0);

export function byBucket(rows: Row[], today: string) {
  const m = new Map<string, Row[]>(BUCKETS.map((b) => [b.id, []]));
  for (const r of rows) m.get(dueBucket(r.task.dueAt, today))!.push(r);
  for (const list of m.values()) list.sort(byImportance);
  return m;
}
