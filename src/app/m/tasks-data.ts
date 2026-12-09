import "server-only";
import { listTasks } from "@/server/crm";
import { flowOf, timesRu } from "@/lib/task-flow";
import { dayKey, dueBucket, dueLabel, hm } from "./dates";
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
  if (seg === "delegated") return rows.filter((r) => (r.task.createdBy === meId || r.task.reviewBy === meId) && r.task.assigneeId && r.task.assigneeId !== meId);
  return rows;
}

/** Results of delegated tasks waiting for my check (accept or return). */
export async function toReview(meId: string) {
  return (await listTasks("review", "me", meId)).filter((r) => r.task.reviewBy === meId);
}

export function toMTask(r: Row, today: string, withAssignee: boolean, meId: string, isAdmin = true): MTask {
  const t = r.task;
  const flow = flowOf(t, meId, isAdmin);
  const marks = [
    flow.needsAck ? "не принята" : null,
    t.status === "open" && flow.reviewNote ? "возвращена" : null,
    flow.postponed ? `перенесена ${timesRu(flow.postponed)}` : null,
  ];
  return {
    id: t.id, title: t.title, clientId: t.clientId, recurring: !!t.recurrence, status: t.status, flow,
    sub: [withAssignee && !t.isPrivate ? r.assigneeName : null, r.clientName, ...marks].filter(Boolean).join(" · "),
    due: dueLabel(t.dueAt, t.dueHasTime, today),
    priority: t.priority as Importance, personal: t.isPrivate,
    canPersonal: t.createdBy === meId && t.assigneeId === meId,
    dueDate: t.dueAt ? dayKey(t.dueAt) : null, dueTime: t.dueAt && t.dueHasTime ? hm(t.dueAt) : null,
    delegatedTo: t.assigneeId && t.assigneeId !== meId && !t.isPrivate ? r.assigneeName ?? "исполнитель" : null,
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

/** «Я поручил» and «Команда»: by person — who has the most overdue first; inside, by due date, then importance. */
export function byPerson(rows: Row[], today: string) {
  const m = new Map<string, { name: string; rows: Row[]; overdue: number }>();
  for (const r of rows) {
    const key = r.task.assigneeId ?? "";
    const g = m.get(key) ?? { name: r.assigneeName ?? "Без исполнителя", rows: [], overdue: 0 };
    g.rows.push(r);
    if (dueBucket(r.task.dueAt, today) === "overdue") g.overdue++;
    m.set(key, g);
  }
  const due = (r: Row) => (r.task.dueAt ? +r.task.dueAt : Number.MAX_SAFE_INTEGER);
  for (const g of m.values()) g.rows.sort((a, b) => due(a) - due(b) || importanceRank(a.task.priority) - importanceRank(b.task.priority));
  return [...m.entries()].map(([id, g]) => ({ id, ...g })).sort((a, b) => b.overdue - a.overdue || b.rows.length - a.rows.length || a.name.localeCompare(b.name, "ru"));
}
