import "server-only";
import { and, count, desc, eq, inArray, isNull, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  directorGroupMember as member, directorGroupMessage as message, directorProject as project,
  directorReceipt as receipt, directorRecord as rec, task,
} from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { labels } from "@/lib/director/types";
import { requireRole } from "@/lib/auth/session";

const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const size = 50;
type Filter = { group: string; project: string; search: string; before: string };

/** Everything the cabinet's bot collected from the allowed groups. Null until the first group is allowed. */
export async function groupBoard(input: Filter) {
  await requireRole("admin");
  const groups = ((await getSetting("directorBot")).value.groups ?? []).filter((g) => g.state !== "new")
    .map((g) => ({ key: g.key, title: g.title, reading: g.state === "on" && !g.left }));
  if (!groups.length) return null;
  const group = groups.find((g) => g.key === input.group)?.key ?? "";
  const keys = group ? [group] : groups.map((g) => g.key);
  const inside = and(inArray(message.groupKey, keys), isNull(message.deletedAt));
  const none = input.project === "none", projectId = uuid.test(input.project) ? input.project : "";

  const [totals, people, saved] = await Promise.all([
    db.select({ id: message.projectId, name: project.name, messages: count(), last: sql<string>`max(${message.sentAt})` }).from(message)
      .leftJoin(project, eq(project.id, message.projectId)).where(inside).groupBy(message.projectId, project.name),
    db.select({ n: count() }).from(member).where(and(inArray(member.groupKey, keys), eq(member.bot, false), sql`${member.role} <> 'left'`)),
    // One receipt per saved item, counted in the project where it was saved.
    db.select({ projectId: receipt.projectId, tasks: sql<number>`count(${receipt.taskId})::int`, records: sql<number>`count(${receipt.recordId})::int` })
      .from(receipt).where(and(isNull(receipt.deletedAt), inArray(receipt.itemId,
        db.select({ id: sql<string>`unnest(${message.items})` }).from(message).where(inside)))).groupBy(receipt.projectId),
  ]);
  const projects = totals.map((t) => {
    const s = saved.find((x) => x.projectId === t.id);
    return { id: t.id, name: t.name ?? "Без проекта", messages: t.messages, tasks: s?.tasks ?? 0, records: s?.records ?? 0 };
  }).sort((a, b) => Number(!a.id) - Number(!b.id) || b.messages - a.messages);

  const terms: (SQL | undefined)[] = [inside];
  if (none) terms.push(isNull(message.projectId));
  if (projectId) terms.push(eq(message.projectId, projectId));
  if (input.search) {
    const low = (f: SQL) => sql`translate(lower(${f}), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')`;
    terms.push(sql`strpos(${low(sql`${message.author} || ' ' || ${message.text}`)}, ${input.search.toLowerCase()}) > 0`);
  }
  if (uuid.test(input.before))
    terms.push(sql`(${message.sentAt}, ${message.id}) < (select b.sent_at, b.id from director_group_message b where b.id = ${input.before})`);
  const rows = await db.select({
    id: message.id, groupKey: message.groupKey, groupId: message.groupId, messageId: message.messageId, author: message.author,
    text: message.text, sentAt: message.sentAt, editedAt: message.editedAt, sorted: sql<boolean>`${message.sortedAt} is not null`,
    items: message.items, projectId: message.projectId, project: project.name,
  }).from(message).leftJoin(project, eq(project.id, message.projectId)).where(and(...terms))
    .orderBy(desc(message.sentAt), desc(message.id)).limit(size + 1);
  const page = rows.slice(0, size);
  const ids = page.flatMap((r) => r.items);
  const results = !ids.length ? [] : await db.select({
    item: receipt.itemId, taskId: receipt.taskId, task: task.title, status: task.status, dueAt: task.dueAt, dueHasTime: task.dueHasTime,
    hidden: task.isPrivate, record: rec.title, kind: rec.kind,
  }).from(receipt).leftJoin(task, eq(task.id, receipt.taskId))
    .leftJoin(rec, and(eq(rec.id, receipt.recordId), isNull(rec.deletedAt)))
    .where(and(inArray(receipt.itemId, ids), isNull(receipt.deletedAt)));
  return {
    groups, group, project: none ? "none" : projectId, search: input.search, projects, people: people[0].n,
    total: totals.reduce((n, t) => n + t.messages, 0),
    rows: page.map(({ items, ...r }) => ({
      ...r, group: groups.find((g) => g.key === r.groupKey)!.title,
      // https://t.me/c/… opens a message of a supergroup for its members.
      url: /^-100\d+$/.test(r.groupId) ? "https://t.me/c/" + r.groupId.slice(4) + "/" + r.messageId : null,
      waiting: items.filter((i) => !results.some((x) => x.item === i)).length,
      results: results.filter((x) => items.includes(x.item)).flatMap((x) =>
        x.taskId && x.task && !x.hidden ? [{ id: x.item, task: true, label: x.status === "done" ? "Выполнена" : "Задача", title: x.task, dueAt: x.dueAt, dueHasTime: !!x.dueHasTime }]
          : x.record ? [{ id: x.item, task: false, label: labels[x.kind as keyof typeof labels] ?? "Запись", title: x.record, dueAt: null, dueHasTime: false }] : []),
    })),
    next: rows.length > size ? page.at(-1)!.id : null,
  };
}
export type Board = NonNullable<Awaited<ReturnType<typeof groupBoard>>>;
