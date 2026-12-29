import { directorOnly, crmOnly } from "@/lib/portal.mjs";
import { and, desc, eq, getTableColumns, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, type Db } from "@/db";
import {
  directorProject as project,
  directorChat as chat,
  directorTurn as turn,
  directorRecord as rec,
  directorReceipt as receipt,
  directorSettings as prefs,
  task,
  document,
  user,
  deal,
  client,
  notification,
} from "@/db/schema";
import { dayKey, dueBucket, hm } from "@/app/m/dates";
import {
  type View,
  type Source,
  type Entry,
  type Context,
  type Project,
  DirectorError,
  writable,
} from "@/lib/director/types";
import { taskVisible } from "../task-visible";
import { directorEditor } from "./review-filter";
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Actor = { id: string; name: string };
export const enabled = () => !crmOnly() && (directorOnly() || process.env.RURIK_DIRECTOR === "1");
export function check(value: unknown, message = "Объект недоступен. Обновите чат."): asserts value {
  if (!value) throw new DirectorError(message);
}
export function access(me: string, id: string | null, projects: Project[], write = false) {
  if (!id) return null;
  const p = projects.find((p) => p.id === id);
  check(p && (!write || writable(p, me)));
  return p;
}
export async function allowed(tx: Tx, me: string, lock = false) {
  const q = tx
    .select()
    .from(project)
    .where(and(isNull(project.deletedAt), or(eq(project.createdBy, me), sql`${project.members} ? ${me}`)))
    .orderBy(project.id);
  const list = lock ? await q.for("share") : await q;
  return directorOnly() ? list.map(p=>({...p,clientId:null,dealId:null})):list;
}
export async function admin(tx: Tx, me: string, lock = false) {
  const q = tx.select({ id: user.id, role: user.role, banned: user.banned }).from(user)
    .where(and(eq(user.id, me), directorEditor(me)));
  const [who] = lock ? await q.for("update") : await q;
  check(who?.role === "admin" && !who.banned);
}
export function live(s: Source, c: Pick<Context, "records" | "tasks" | "projects">) {
  if (s.projectName)
    return c.projects.some(p => p.id === s.projectId && p.id === s.id && p.name === s.label && !p.archived);
  if (s.task) return c.tasks.some((t) => t.id === s.id && t.projectId === s.projectId);
  return c.records.some(
    (m) => m.id === s.id && m.projectId === s.projectId && m.version === s.version && m.status === "confirmed",
  );
}
const previewLength = 6000;

export async function context(
  tx: Tx,
  me: string,
  projects: Project[],
  projectId: string | null,
  topic: string | null,
  mode: "full" | "check" | "preview" = "full",
): Promise<Context> {
  const ids = projects.map((p) => p.id);
  const people = await tx
    .select({ id: user.id, name: user.name, leader: sql<boolean>`coalesce(${user.role} = 'admin',false)` })
    .from(user)
    .where(
      and(
        or(eq(user.banned, false), isNull(user.banned)),
        or(eq(user.role, "admin"), eq(user.role, "manager"), isNull(user.role)),
      ),
    )
    .orderBy(user.name);
  const links = await tx
    .select({ taskId: receipt.taskId, p: receipt.projectId, source: receipt.sourceId, by: receipt.createdBy })
    .from(receipt)
    .where(isNull(receipt.deletedAt))
    .orderBy(desc(receipt.createdAt));
  const byTask = new Map(links.reverse().map((l) => [l.taskId, l]));
  const ts = await tx
    .select({
      id: task.id, title: task.title, assigneeId: task.assigneeId, isPrivate: task.isPrivate,
      reviewBy: task.reviewBy, status: task.status, dueAt: task.dueAt, dueHasTime: task.dueHasTime,
    })
    .from(task)
    .where(and(taskVisible(me), or(eq(task.status, "open"), eq(task.status, "review"))))
    .orderBy(task.dueAt);
  const today = dayKey(new Date());
  const tasks = ts.flatMap((t) => {
    const l = byTask.get(t.id);
    if (l?.p && !ids.includes(l.p)) return [];
    return [
      {
        id: t.id,
        title: t.title,
        assignee: t.assigneeId,
        personal: t.isPrivate,
        reviewer: t.reviewBy,
        projectId: l?.p ?? null,
        status: t.status,
        date: t.dueAt ? dayKey(t.dueAt) : "",
        time: t.dueHasTime && t.dueAt ? hm(t.dueAt) : "",
        overdue: dueBucket(t.dueAt, today, t.dueHasTime) === "overdue",
        source: l?.by === me ? l.source : undefined,
      },
    ];
  });
  // Recheck the same permissions, versions and dependencies in every mode.
  // Only full-text operations need entire documents transferred from Postgres.
  const body = <T extends typeof rec.body | typeof document.textContent>(column: T) =>
    mode === "check" ? sql<string>`''::text`
      : mode === "preview" ? sql<string>`left(${column}, ${previewLength})` : column;
  const fields = { ...getTableColumns(rec), body: body(rec.body) };
  const visibleRecords = and(
    isNull(rec.deletedAt), or(and(isNull(rec.projectId), eq(rec.createdBy, me)), inArray(rec.projectId, ids)),
  );
  const rows = directorOnly() ? (await tx
    .select(fields)
    .from(rec)
    .where(and(visibleRecords, isNull(rec.documentId)))
    .orderBy(desc(rec.createdAt))).map(r => ({ r, doc: null })) : await tx
    .select({
      r: fields,
      doc: {
        id: document.id,
        title: document.title,
        status: document.textStatus,
        version: document.version,
        body: body(document.textContent),
      },
    })
    .from(rec)
    .leftJoin(document, and(eq(rec.documentId, document.id), isNull(document.deletedAt)))
    .where(visibleRecords)
    .orderBy(desc(rec.createdAt));
  // Linked CRM documents are resolved afresh. All readers here have the existing administrator role.
  const records: Entry[] = rows.flatMap(({ r, doc }) => {
    if (r.kind === "document" && !doc) return [];
    const { storageKey, createdAt, sourceId, ...data } = r;
    return [
      {
        ...data,
        sourceId: r.createdBy === me ? sourceId : null,
        createdAt: createdAt.toISOString(),
        file: !!storageKey,
        ...(doc
          ? {
              title: doc.title,
              version: doc.version,
              status: doc.status === "done" ? "confirmed" : doc.status,
              body: doc.status === "done" ? (doc.body ?? "") : "",
            }
          : {}),
      },
    ];
  });
  let valid = records;
  for (let n = 0; n < records.length; n++) {
    const next = valid.filter((r) => r.dependencies.every((s) => live(s, { records: valid, tasks, projects })));
    if (next.length === valid.length) break;
    valid = next;
  }
  return { me, projectId, topic: topic && ids.includes(topic) ? topic : null, projects, people, tasks, records: valid };
}
export async function state(
  me: string,
  opts: { chatId?: string; projectId?: string | null; source?: string; task?: string } = {},
): Promise<View> {
  return db.transaction(async (tx) => {
    await admin(tx, me, true);
    const projects = await allowed(tx, me, true);
    const visible = (id: string | null) => !id || projects.some((p) => p.id === id);
    let target = opts.chatId,
      source = opts.source;
    if (opts.task) {
      const [r] = await tx
        .select({ source: receipt.sourceId, p: receipt.projectId })
        .from(receipt)
        .innerJoin(task, eq(receipt.taskId, task.id))
        .where(
          and(eq(receipt.createdBy, me), eq(receipt.taskId, opts.task), taskVisible(me), isNull(receipt.deletedAt)),
        );
      check(r && visible(r.p), "У этой задачи нет доступной исходной реплики.");
      source = r.source;
    }
    if (source) {
      const [t] = await tx
        .select()
        .from(turn)
        .where(and(eq(turn.createdBy, me), eq(turn.id, source), isNull(turn.deletedAt)));
      check(t);
      target = t.chatId;
    }
    const list = (
      await tx
        .select({ id: chat.id, name: chat.name, projectId: chat.projectId })
        .from(chat)
        .where(and(eq(chat.createdBy, me), isNull(chat.deletedAt)))
        .orderBy(desc(chat.updatedAt))
    ).filter((x) => visible(x.projectId));
    if (target) check(list.some((x) => x.id === target));
    const projectId = opts.projectId ?? null;
    check(visible(projectId));
    target = target ?? list.find((x) => x.projectId === projectId)?.id;
    if (!target) {
      const [row] = await tx.insert(chat).values({ projectId, createdBy: me, name: "Новая беседа" }).returning();
      target = row.id;
      list.unshift({ id: target, projectId, name: row.name });
    }
    const [current] = await tx.select().from(chat).where(eq(chat.id, target));
    const c = await context(tx, me, projects, current.projectId, current.topic, "preview");
    const unavailable = await tx
      .select({ turnId: receipt.turnId, sourceId: receipt.sourceId, p: receipt.projectId })
      .from(receipt)
      .where(eq(receipt.createdBy, me));
    const hidden = new Set(unavailable.filter((o) => !visible(o.p)).flatMap((o) => [o.turnId, o.sourceId]));
    const rows = await tx
      .select({
        id: turn.id,
        query: turn.query,
        answer: turn.answer,
        spoken: turn.spoken,
        sources: turn.sources,
        createdAt: turn.createdAt,
      })
      .from(turn)
      // Draft snapshots have no reply. Avoid loading their full text on every chat read.
      .where(and(eq(turn.chatId, target), eq(turn.createdBy, me), eq(turn.finished, true),
        ne(turn.answer, ""), isNull(turn.deletedAt)))
      .orderBy(turn.createdAt);
    const turns = rows
      .filter((t) => !hidden.has(t.id))
      .map((t) => ({
        ...t,
        createdAt: t.createdAt.toISOString(),
        ...(!t.sources.every((s) => live(s, c))
          ? { answer: "Источник изменился или больше недоступен. Обновите запрос.", spoken: "", sources: [] }
          : {}),
      }));
    const results = (
      await tx
        .select({ r: receipt, read: notification.readAt })
        .from(receipt)
        .innerJoin(turn, eq(turn.id, receipt.turnId))
        .leftJoin(notification, eq(notification.id, receipt.id))
        .where(and(eq(turn.chatId, target), eq(receipt.createdBy, me), isNull(receipt.deletedAt)))
    ).flatMap(({ r, read }) => {
      if (!visible(r.projectId)) return [];
      if (r.action === "project") {
        const target = projects.find((p) => p.id === r.projectId);
        return target ? [{ ...r, title: target.name }] : [];
      }
      const object = r.taskId
        ? c.tasks.find((t) => t.id === r.taskId)
        : c.records.find((m) => m.id === r.recordId && m.status !== "replaced");
      return object ? [{ ...r, title: object.title, notice: read ? "read" : r.notice }] : [];
    });
    const [setting] = await tx.select().from(prefs).where(eq(prefs.createdBy, me));
    const clients = directorOnly()?[]:await tx
      .select({ id: client.id, name: client.name })
      .from(client)
      .where(isNull(client.deletedAt))
      .orderBy(client.name);
    const deals = directorOnly()?[]:await tx
      .select({ id: deal.id, name: deal.title, clientId: deal.clientId })
      .from(deal)
      .where(isNull(deal.deletedAt));
    const docs = directorOnly()?[]:await tx
      .select({ id: document.id, name: document.title })
      .from(document)
      .where(isNull(document.deletedAt))
      .orderBy(desc(document.createdAt));
    // Never send file bytes or storage paths. Source fragments are fetched on demand.
    return {
      ...c,
      tasksOnly:directorOnly(),
      // PostgreSQL counts Unicode characters while slice counts UTF-16 code units.
      records: c.records.map((m) => ({ ...m, body: m.body.slice(0, previewLength) })),
      chats: list,
      clients,
      deals,
      docs,
      turns,
      results,
      automatic: !!setting?.automatic,
      chatId: current.id,
      revision: current.revision,
      input: current.input,
      items: current.items.filter(
        (i) => visible(i.projectId) && (!i.dependencies || i.dependencies.every((s) => live(s, c))),
      ),
      counter: current.counter,
    };
  });
}
