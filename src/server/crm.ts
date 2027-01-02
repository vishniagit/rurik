import "server-only";
import { directorOnly } from "@/lib/portal.mjs";
import { overdueTask } from "./task-deadline";
import { and, asc, desc, eq, ilike, inArray, isNull, gte, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import type { ClientStatus, Segment } from "@/lib/crm/constants";
import { countDirectory, directoryStatus, DIRECTORY_SIZE } from "@/lib/crm/directory";

/** Lists show at most this many rows; the query takes one more to know that more exist. */
export const LIST_LIMIT = 500;
import { activity, client, contact, deal, dictionaryItem, note, pipelineStage, task, user } from "@/db/schema";
import { taskVisible, taskVisibleRaw } from "@/server/task-visible";

export type ClientFilters = { q?: string; segment?: Segment; status?: string; owner?: string; tag?: string; sort?: "recent" | "name" | "created" };

function escapeLike(s: string) {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** A contact can match its parent card, without multiplying the number of results. */
function counterpartyMatch(query: string) {
  const q = `%${escapeLike(query.trim())}%`;
  const digits = query.replace(/\D/g, "");
  const number = digits.length >= 4 ? `%${digits}%` : undefined;
  return or(
    ilike(client.name, q), ilike(client.legalName, q), ilike(client.email, q), ilike(client.inn, number ?? q),
    number ? sql`regexp_replace(coalesce(${client.phone}, ''), '[^0-9]', '', 'g') like ${number}` : undefined,
    sql`exists (select 1 from ${contact} where ${contact.clientId} = ${client.id} and (
      ${contact.name} ilike ${q} or ${contact.email} ilike ${q}
      ${number ? sql`or regexp_replace(coalesce(${contact.phone}, ''), '[^0-9]', '', 'g') like ${number}` : sql``}))`,
  )!;
}

function directoryConditions(f: ClientFilters, meId: string, scopeOwner: string | null) {
  const where: SQL[] = [isNull(client.deletedAt)];
  if (scopeOwner) where.push(eq(client.ownerId, scopeOwner));
  if (f.q) where.push(counterpartyMatch(f.q));
  if (f.owner === "me") where.push(eq(client.ownerId, meId));
  else if (f.owner && f.owner !== "all") where.push(eq(client.ownerId, f.owner));
  if (f.tag) where.push(sql`${f.tag} = any(${client.tags})`);
  return where;
}

export async function directoryCounts(f: ClientFilters, meId: string, owner: string | null) {
  const rows: {segment: Segment; status: ClientStatus; n: number}[] = await db.select({segment:client.segment, status:client.status, n:sql<number>`count(*)::int`})
    .from(client).where(and(...directoryConditions(f,meId,owner))).groupBy(client.segment,client.status);
  return countDirectory(rows, f);
}

export async function listClients(f: ClientFilters, meId: string, scopeOwner: string | null = null, offset?: number) {
  const where=directoryConditions(f,meId,scopeOwner);
  if (f.segment) where.push(eq(client.segment, f.segment));
  const status = directoryStatus(f.status);
  if (status) where.push(eq(client.status, status));
  else where.push(sql`${client.status} not in ('archived', 'cold')`);

  const order =
    f.sort === "name" ? [asc(client.name)] : f.sort === "created" ? [desc(client.createdAt)] : [desc(sql`coalesce(${client.lastActivityAt}, ${client.createdAt})`)];

  return db
    .select({
      id: client.id, kind: client.kind, name: client.name, inn: client.inn, phone: client.phone, email: client.email,
      segment: client.segment, status: client.status, tags: client.tags, ownerId: client.ownerId, ownerName: user.name,
      lastActivityAt: client.lastActivityAt, createdAt: client.createdAt,
      openDeals: sql<number>`(select count(*)::int from ${deal} d join ${pipelineStage} s on s.id = d.stage_id where d.client_id = ${client.id} and d.deleted_at is null and s.kind = 'open')`,
      openTasks: sql<number>`(select count(*)::int from ${task} t where t.client_id = ${client.id} and t.status = 'open' and ${taskVisibleRaw(meId)})`,
    })
    .from(client)
    .leftJoin(user, eq(user.id, client.ownerId))
    .where(and(...where))
    .orderBy(...order, asc(client.id))
    .limit(offset === undefined ? 100 : DIRECTORY_SIZE)
    .offset(offset ?? 0);
}

/** `viewerId` decides which personal tasks show; without it none do. */
export async function getClient(id: string, scopeOwner: string | null = null, viewerId: string | null = null) {
  const [c] = await db
    .select({ client, ownerName: user.name })
    .from(client)
    .leftJoin(user, eq(user.id, client.ownerId))
    .where(and(eq(client.id, id), isNull(client.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined));
  if (!c) return null;
  const [contacts, deals, tasks, notes, timeline] = await Promise.all([
    db.select().from(contact).where(eq(contact.clientId, id)).orderBy(desc(contact.isPrimary), asc(contact.name)),
    db
      .select({ deal, stageName: pipelineStage.name, stageColor: pipelineStage.color, stageKind: pipelineStage.kind })
      .from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(deal.clientId, id), isNull(deal.deletedAt)))
      .orderBy(desc(deal.createdAt)),
    db
      .select({ task, assigneeName: user.name })
      .from(task)
      .leftJoin(user, eq(user.id, task.assigneeId))
      .where(and(eq(task.clientId, id), taskVisible(viewerId)))
      .orderBy(asc(task.status), sql`${task.dueAt} asc nulls last`, desc(task.createdAt)),
    db.select({ note, authorName: user.name }).from(note).leftJoin(user, eq(user.id, note.createdBy)).where(eq(note.clientId, id)).orderBy(desc(note.pinned), desc(note.createdAt)),
    db.select({ activity, actorName: user.name }).from(activity).leftJoin(user, eq(user.id, activity.actorId)).where(eq(activity.clientId, id)).orderBy(desc(activity.createdAt)).limit(200),
  ]);
  return { ...c.client, ownerName: c.ownerName, contacts, deals, tasks, notes, timeline };
}

export async function listStages() {
  return db.select().from(pipelineStage).orderBy(asc(pipelineStage.position), asc(pipelineStage.createdAt));
}

export async function listDealsBoard(f: { owner?: string; q?: string }, meId: string, scopeOwner: string | null = null) {
  const where: SQL[] = [isNull(deal.deletedAt)];
  if (scopeOwner) where.push(or(eq(client.ownerId, scopeOwner), eq(deal.ownerId, scopeOwner))!);
  if (f.owner === "me") where.push(eq(deal.ownerId, meId));
  if (f.q) where.push(or(ilike(deal.title, `%${escapeLike(f.q)}%`), ilike(client.name, `%${escapeLike(f.q)}%`))!);
  return db
    .select({
      id: deal.id, title: deal.title, amount: deal.amount, currency: deal.currency, stageId: deal.stageId, position: deal.position,
      expectedCloseDate: deal.expectedCloseDate, ownerId: deal.ownerId, ownerName: user.name, clientId: client.id, clientName: client.name,
      updatedAt: deal.updatedAt, description: deal.description,
    })
    .from(deal)
    .innerJoin(client, eq(client.id, deal.clientId))
    .leftJoin(user, eq(user.id, deal.ownerId))
    .where(and(...where))
    .orderBy(asc(deal.position), desc(deal.updatedAt));
}

/** Важные first, then обычные, then «потом» (the text values do not sort that way by themselves). */
const PRIORITY_ORDER = sql`case ${task.priority} when 'high' then 0 when 'normal' then 1 else 2 end`;

export type TaskView = "today" | "overdue" | "upcoming" | "nodate" | "done" | "all" | "review";

export async function assignedTask(id: string, me: { id: string; role: string }) {
  const { taskInScope } = await import("./scope");
  if (!await taskInScope(me, id)) return [];
  return db.select({ task, assigneeName: user.name, clientName: sql<null>`null` }).from(task)
    .leftJoin(user, eq(task.assigneeId, user.id))
    .where(and(eq(task.id, id), taskVisible(me.id), or(eq(task.assigneeId, me.id), eq(task.reviewBy, me.id))));
}

export async function listTasks(view: TaskView, who: "me" | "all" | string, meId: string, segment?: "personal" | "delegated" | "check" | "team" | "mine") {
  const where: SQL[] = [];
  if (segment === "personal") where.push(eq(task.isPrivate, true));
  if (segment === "delegated") where.push(or(eq(task.createdBy, meId), eq(task.reviewBy, meId))!, sql`${task.assigneeId} <> ${meId}`);
  if (segment === "check") where.push(eq(task.reviewBy, meId));
  const startOfTomorrow = sql`(date_trunc('day', now() at time zone 'Europe/Moscow') + interval '1 day') at time zone 'Europe/Moscow'`;
  // «На проверке» for me: results I have to check, and my own results waiting for a check.
  if (view === "review" && who === "me") where.push(or(eq(task.reviewBy, meId), eq(task.assigneeId, meId))!);
  else if (who === "me") where.push(eq(task.assigneeId, meId));
  else if (who !== "all") where.push(eq(task.assigneeId, who));
  where.push(taskVisible(meId));
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  if (scope) where.push(or(eq(task.assigneeId, meId), eq(task.createdBy, meId), clientIdVisible(task.clientId, scope.owner))!);
  if (view === "done") where.push(eq(task.status, "done"));
  else if (view === "review") where.push(eq(task.status, "review"));
  else {
    where.push(eq(task.status, "open"));
    if (view === "today") where.push(sql`${task.dueAt} < ${startOfTomorrow}`);
    if (view === "overdue") where.push(overdueTask);
    if (view === "upcoming") where.push(gte(task.dueAt, startOfTomorrow as unknown as Date));
    if (view === "nodate") where.push(isNull(task.dueAt));
  }
  if(directorOnly()) {
    const tasks = await db.select({task, assigneeName:user.name})
      .from(task).leftJoin(user, eq(user.id,task.assigneeId)).where(and(...where))
      .orderBy(view === "done" ? desc(task.completedAt) : view === "review" ? asc(task.submittedAt) : sql`${task.dueAt} asc nulls last`, PRIORITY_ORDER,desc(task.createdAt));
    return tasks.map(r=>({...r,task:{...r.task,clientId:null,dealId:null},clientName:null,dealTitle:null}));
  }
  const query = db
    .select({ task, assigneeName: user.name, clientName: client.name, dealTitle: deal.title })
    .from(task)
    .leftJoin(user, eq(user.id, task.assigneeId))
    .leftJoin(client, eq(client.id, task.clientId))
    .leftJoin(deal, eq(deal.id, task.dealId))
    .where(where.length ? and(...where) : undefined)
    .orderBy(view === "done" ? desc(task.completedAt) : view === "review" ? asc(task.submittedAt) : sql`${task.dueAt} asc nulls last`, PRIORITY_ORDER, desc(task.createdAt));
  return segment ? query : query.limit(LIST_LIMIT);
}

export async function taskCounts(meId: string) {
  const [rv] = await db.select({ n: sql<number>`count(*)::int` }).from(task).where(and(eq(task.status, "review"), eq(task.reviewBy, meId)));
  const [r] = await db
    .select({
      today: sql<number>`count(*) filter (where ${task.dueAt} < (date_trunc('day', now() at time zone 'Europe/Moscow') + interval '1 day') at time zone 'Europe/Moscow')::int`,
      overdue: sql<number>`count(*) filter (where ${overdueTask})::int`,
    })
    .from(task)
    .where(and(eq(task.status, "open"), eq(task.assigneeId, meId)));
  return { today: r?.today ?? 0, overdue: r?.overdue ?? 0, review: rv?.n ?? 0 };
}

export async function activeUsers() {
  return db.select({ id: user.id, name: user.name }).from(user).where(or(eq(user.banned, false), isNull(user.banned))).orderBy(asc(user.name));
}

export async function clientOptions(ids?: string[]) {
  const { currentScope } = await import("@/server/scope");
  const scope = await currentScope();
  return db
    .select({ id: client.id, name: client.name })
    .from(client)
    .where(and(isNull(client.deletedAt), ids ? inArray(client.id, ids) : sql`${client.status} <> 'cold'`, scope ? eq(client.ownerId, scope.owner) : undefined))
    .orderBy(asc(client.name))
    .limit(2000);
}

export async function dictionary(name: "client_source" | "client_tag" | "deal_loss_reason") {
  return db.select().from(dictionaryItem).where(eq(dictionaryItem.dictionary, name)).orderBy(asc(dictionaryItem.position), asc(dictionaryItem.value));
}

export async function allTags(scopeOwner: string | null) {
  const rows = await db.execute<{ tag: string }>(sql`select distinct unnest(tags) as tag from client where deleted_at is null
    ${scopeOwner ? sql`and owner_id = ${scopeOwner}` : sql``} order by 1`);
  return rows.map((r) => r.tag);
}

/** Global search for the command palette: clients, deals, tasks, documents (incl. text inside), mail. */
export async function searchEverything(q: string, accountIds: string[] = [], scopeOwner: string | null = null, hiddenFolders: string[] = [], viewerId: string | null = null) {
  const { documentFolderVisible } = await import("@/server/documents/folders");
  const { document, mailThread, billingDoc } = await import("@/db/schema");
  const like = `%${escapeLike(q.trim())}%`;
  const tsq = sql`websearch_to_tsquery('russian', ${q.trim()})`;
  const numberQ = q.trim().replace(/^(сч[её]т|кп|акт|договор|№)\s*/i, "").replace(/^№\s*/, "");
  const { listArticles } = await import("@/server/knowledge/queries");
  const [clients, deals, tasks, docs, mail, billing, articles] = await Promise.all([
    db.select({ id: client.id, name: client.name, inn: client.inn }).from(client)
      .where(and(isNull(client.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined, counterpartyMatch(q)))
      .orderBy(desc(sql`similarity(${client.name}, ${q})`)).limit(6),
    db.select({ id: deal.id, title: deal.title, clientName: client.name }).from(deal).innerJoin(client, eq(client.id, deal.clientId))
      .where(and(isNull(deal.deletedAt), scopeOwner ? or(eq(client.ownerId, scopeOwner), eq(deal.ownerId, scopeOwner)) : undefined, ilike(deal.title, like))).limit(5),
    db.select({ id: task.id, title: task.title, clientId: task.clientId }).from(task).where(and(eq(task.status, "open"), ilike(task.title, like), taskVisible(viewerId),
      scopeOwner ? sql`(${task.clientId} is null or ${task.clientId} in (select id from client where owner_id = ${scopeOwner}))` : undefined)).limit(5),
    db.select({ id: document.id, title: document.title }).from(document)
      .where(and(isNull(document.deletedAt), documentFolderVisible(hiddenFolders), scopeOwner ? sql`(${document.clientId} is null or ${document.clientId} in (select id from client where owner_id = ${scopeOwner}))` : undefined, or(ilike(document.title, like), sql`to_tsvector('russian', coalesce(${document.title}, '') || ' ' || coalesce(${document.textContent}, '')) @@ ${tsq}`)))
      .orderBy(desc(document.createdAt)).limit(5),
    db.select({ id: mailThread.id, subject: mailThread.subject, lastFrom: mailThread.lastFrom }).from(mailThread)
      .where(and(accountIds.length ? inArray(mailThread.accountId, accountIds) : sql`false`, or(ilike(mailThread.subject, like), ilike(mailThread.lastFrom, like)))).orderBy(desc(mailThread.lastMessageAt)).limit(5),
    db.select({ id: billingDoc.id, kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date, total: billingDoc.total, clientName: client.name })
      .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId))
      .where(and(isNull(billingDoc.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined, or(ilike(billingDoc.number, numberQ ? `%${escapeLike(numberQ)}%` : like), ilike(client.name, like))))
      .orderBy(desc(billingDoc.date)).limit(5),
    listArticles({ q: q.trim() }, 5),
  ]);
  return { clients, deals, tasks, docs, mail, billing: billing.map((b) => ({ ...b, link: `/billing/${b.id}` })), articles: articles.map((a) => ({ id: a.id, title: a.title, link: `/knowledge/${a.id}` })) };
}

export async function getDeal(id: string, accountIds: string[] = [], scopeOwner: string | null = null, viewerId: string | null = null) {
  const { calendarEvent, document, mailThread } = await import("@/db/schema");
  const { currentHiddenFolders, documentFolderVisible } = await import("@/server/documents/folders");
  const [d] = await db
    .select({ deal, clientName: client.name, stageName: pipelineStage.name, stageColor: pipelineStage.color, stageKind: pipelineStage.kind, ownerName: user.name })
    .from(deal)
    .innerJoin(client, eq(client.id, deal.clientId))
    .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
    .leftJoin(user, eq(user.id, deal.ownerId))
    .where(and(eq(deal.id, id), isNull(deal.deletedAt), scopeOwner ? or(eq(client.ownerId, scopeOwner), eq(deal.ownerId, scopeOwner)) : undefined));
  if (!d) return null;
  const [tasks, events, docs, notes, timeline, threads] = await Promise.all([
    db.select({ task, assigneeName: user.name }).from(task).leftJoin(user, eq(user.id, task.assigneeId)).where(and(eq(task.dealId, id), taskVisible(viewerId))).orderBy(asc(task.status), sql`${task.dueAt} asc nulls last`),
    db.select().from(calendarEvent).where(eq(calendarEvent.dealId, id)).orderBy(desc(calendarEvent.startAt)),
    db.select({ id: document.id, title: document.title, mime: document.mime, size: document.size, hasThumb: document.hasThumb, createdAt: document.createdAt })
      .from(document).where(and(eq(document.dealId, id), isNull(document.deletedAt), documentFolderVisible(await currentHiddenFolders()))).orderBy(desc(document.createdAt)),
    db.select({ note, authorName: user.name }).from(note).leftJoin(user, eq(user.id, note.createdBy)).where(eq(note.dealId, id)).orderBy(desc(note.createdAt)),
    db.select({ activity, actorName: user.name }).from(activity).leftJoin(user, eq(user.id, activity.actorId)).where(eq(activity.dealId, id)).orderBy(desc(activity.createdAt)).limit(100),
    db.select({ id: mailThread.id, subject: mailThread.subject, lastMessageAt: mailThread.lastMessageAt, lastFrom: mailThread.lastFrom })
      .from(mailThread).where(and(eq(mailThread.clientId, d.deal.clientId), accountIds.length ? inArray(mailThread.accountId, accountIds) : sql`false`)).orderBy(desc(mailThread.lastMessageAt)).limit(10),
  ]);
  return { ...d, tasks, events, docs, notes, timeline, threads };
}
