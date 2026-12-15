import "server-only";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { and, desc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, document, inboxItem, user } from "@/db/schema";
import { currentHiddenFolders, documentFolderVisible } from "@/server/documents/folders";

export type InboxView = "new" | "done" | "dismissed";

/** Email-sourced items are visible only if their mailbox is visible to the user. */
export function visibleInboxWhere(accountIds: string[]): SQL {
  const ids = accountIds.length ? sql.join(accountIds.map((i) => sql`${i}::uuid`), sql`, `) : sql`null::uuid`;
  return sql`(${inboxItem.source} <> 'email' or exists (select 1 from mail_message m where m.id::text = ${inboxItem.sourceRef} and m.account_id in (${ids})))`;
}

/** An absent grant, including a removed group, is visible only to administrators. */
export async function groupAccess(me:{id:string;role:string}){
  if(me.role==="admin") return undefined;
  const {value}=await getSetting("telegram");
  const groups=value.intakeGroupIds.filter(id=>value.groupReaders[id]?.includes(me.id));
  const others=sql`(${inboxItem.source} <> 'telegram' or coalesce(${inboxItem.sourceRef},'') not like 'group:%')`;
  return groups.length ? sql`(${others} or split_part(${inboxItem.sourceRef},':',2) in (${sql.join(groups.map(g=>sql`${g}`),sql`, `)}))` : others;
}

/** «Только свои клиенты»: items already linked to another manager's client are not shown. */
async function inboxScope(): Promise<SQL | undefined> {
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  return and(await groupAccess(await requireUser()),scope ? clientIdVisible(inboxItem.clientId, scope.owner) : undefined);
}

/** May this person see (and so act on) the item: its mailbox and its client. For actions, outside the page queries. */
export async function canSeeInboxItem(me: { id: string; role: string }, id: string) {
  const { visibleAccountIds } = await import("@/server/mail/access");
  const { ownerScope, clientIdVisible } = await import("@/server/scope");
  const [row] = await db.select({ id: inboxItem.id }).from(inboxItem)
    .where(and(eq(inboxItem.id, id), visibleInboxWhere(await visibleAccountIds(me)), await groupAccess(me), clientIdVisible(inboxItem.clientId, await ownerScope(me))));
  return !!row;
}

export async function listInbox(view: InboxView, accountIds: string[]) {
  const where: SQL =
    view === "new" ? inArray(inboxItem.status, ["new", "analyzing", "suggested", "error"]) : view === "done" ? eq(inboxItem.status, "done") : eq(inboxItem.status, "dismissed");
  return db
    .select({
      id: inboxItem.id, source: inboxItem.source, title: inboxItem.title, fromLabel: inboxItem.fromLabel, status: inboxItem.status,
      createdAt: inboxItem.createdAt, clientName: client.name, ai: inboxItem.ai, autoApplied: inboxItem.autoApplied, userName: user.name,
      snippet: sql<string>`left(regexp_replace(${inboxItem.body}, '\\s+', ' ', 'g'), 160)`,
      docs: sql<number>`coalesce(array_length(${inboxItem.documentIds}, 1), 0)`,
    })
    .from(inboxItem)
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .leftJoin(user, eq(user.id, inboxItem.userId))
    .where(and(where, visibleInboxWhere(accountIds), await inboxScope()))
    .orderBy(desc(inboxItem.createdAt))
    .limit(300);
}

export async function getInboxItem(id: string, accountIds: string[]) {
  const [row] = await db
    .select({ item: inboxItem, clientName: client.name, userName: user.name })
    .from(inboxItem)
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .leftJoin(user, eq(user.id, inboxItem.userId))
    .where(and(eq(inboxItem.id, id), visibleInboxWhere(accountIds), await inboxScope()));
  if (!row) return null;
  const docs = row.item.documentIds.length
    ? await db.select({ id: document.id, title: document.title, mime: document.mime, hasThumb: document.hasThumb, size: document.size }).from(document)
        .where(and(inArray(document.id, row.item.documentIds), documentFolderVisible(await currentHiddenFolders())))
    : [];
  return { ...row.item, clientName: row.clientName, userName: row.userName, docs };
}

export async function inboxCounts() {
  const [r] = await db
    .select({ open: sql<number>`count(*) filter (where ${inboxItem.status} in ('new','analyzing','suggested','error'))::int` })
    .from(inboxItem);
  return r?.open ?? 0;
}

export async function aiUsageThisMonth() {
  const [r] = await db
    .select({ items: sql<number>`count(*)::int`, tokens: sql<number>`coalesce(sum(${inboxItem.aiTokens}), 0)::int` })
    .from(inboxItem)
    .where(and(sql`${inboxItem.aiTokens} is not null`, sql`${inboxItem.createdAt} >= date_trunc('month', now())`));
  return { items: r?.items ?? 0, tokens: Number(r?.tokens ?? 0) };
}

/** One row per Telegram message, including processed items, under the same ACL as its inbox card. */
export async function groupFeed(group: string, search: string, before: string) {
  const id = sql<string>`split_part(${inboxItem.sourceRef}, ':', 2)`;
  const visible = and(eq(inboxItem.source, "telegram"),
    sql`${inboxItem.sourceRef} like 'group:%'`, await inboxScope());
  const message = sql<string>`coalesce(${inboxItem.groupMessage}->>'text', ${inboxItem.body})`;
  const groups = await db.selectDistinctOn([id], {
    id, name: sql<string>`coalesce(${inboxItem.groupMessage}->>'group',split_part(${inboxItem.fromLabel},' · ',1),${id})`,
  }).from(inboxItem).where(visible).orderBy(id, desc(inboxItem.createdAt), desc(inboxItem.id));
  const terms = [visible];
  if (group) terms.push(sql`${id} = ${group}`);
  if (search) {
    // Literal substring, including %, _ and Cyrillic even on a C-locale PostgreSQL installation.
    const normalize = (field: SQL) => sql`translate(lower(${field}), 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя')`;
    terms.push(sql`strpos(${normalize(sql`concat_ws(' ', ${inboxItem.fromLabel}, ${message})`)}, ${search.toLowerCase()}) > 0`);
  }
  if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(before)) {
    const anchor = db.select({ date: inboxItem.createdAt, id: inboxItem.id }).from(inboxItem)
      .where(and(visible, eq(inboxItem.id, before)));
    terms.push(sql`(${inboxItem.createdAt}, ${inboxItem.id}) < ${anchor}`);
  }
  const rows = await db.select({
    id: inboxItem.id, author: inboxItem.fromLabel, ref: inboxItem.sourceRef, text: message,
    status: inboxItem.status, received: inboxItem.createdAt,
    sent: sql<string | null>`${inboxItem.groupMessage}->>'sent'`,
    edited: sql<string | null>`${inboxItem.groupMessage}->>'edited'`,
  }).from(inboxItem).where(and(...terms)).orderBy(desc(inboxItem.createdAt), desc(inboxItem.id)).limit(51);
  return { groups, rows: rows.slice(0, 50), next: rows.length > 50 ? rows[49].id : null };
}
