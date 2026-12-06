import "server-only";
import { and, asc, desc, eq, ilike, isNull, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, deal, document, documentVersion, folder, inboxItem, mailMessage, user } from "@/db/schema";
import { currentHiddenFolders, documentFolderVisible } from "./folders";

/** «Документы» shows at most this many files; the query takes one more to know that more exist. */
export const DOCS_LIMIT = 300;

export type DocFilters = { q?: string; folder?: string; clientId?: string; kind?: string; consultationId?: string };

const KIND_SQL: Record<string, SQL> = {
  pdf: sql`${document.mime} = 'application/pdf'`,
  image: sql`${document.mime} like 'image/%'`,
  office: sql`(${document.mime} ~ '(msword|officedocument|opendocument|ms-excel|ms-powerpoint|rtf)')`,
  media: sql`(${document.mime} like 'audio/%' or ${document.mime} like 'video/%')`,
};

export async function listDocuments(f: DocFilters) {
  const where: SQL[] = [isNull(document.deletedAt)];
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  if (scope) where.push(clientIdVisible(document.clientId, scope.owner)!);
  const hidden = documentFolderVisible(await currentHiddenFolders());
  if (hidden) where.push(hidden);
  if (f.folder === "none") where.push(isNull(document.folderId));
  else if (f.folder === "suggested") where.push(isNull(document.clientId), sql`${document.suggestedClientId} is not null`);
  // A folder shows everything inside it, subfolders included.
  else if (f.folder && /^[0-9a-f-]{36}$/.test(f.folder)) where.push(sql`${document.folderId} in (select id from folder where id = ${f.folder} or parent_id = ${f.folder})`);
  if (f.consultationId) where.push(eq(document.consultationId, f.consultationId));
  if (f.clientId) where.push(eq(document.clientId, f.clientId));
  if (f.kind && KIND_SQL[f.kind]) where.push(KIND_SQL[f.kind]);
  let rank: SQL | undefined;
  if (f.q?.trim()) {
    const q = f.q.trim();
    const tsq = sql`websearch_to_tsquery('russian', ${q})`;
    const vec = sql`to_tsvector('russian', coalesce(${document.title}, '') || ' ' || coalesce(${document.textContent}, ''))`;
    where.push(or(sql`${vec} @@ ${tsq}`, ilike(document.title, `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`))!);
    rank = sql`ts_rank(${vec}, ${tsq})`;
  }
  return db
    .select({
      id: document.id, title: document.title, mime: document.mime, size: document.size, version: document.version, hasThumb: document.hasThumb,
      textStatus: document.textStatus, folderId: document.folderId, clientId: document.clientId, clientName: client.name, source: document.source,
      createdAt: document.createdAt, authorName: user.name, pages: document.pages, summary: document.summary,
      // The reason may quote another manager's client.
      linkReason: scope ? sql<string | null>`case when ${document.clientId} is null and ${document.suggestedClientId} not in (select id from client where owner_id = ${scope.owner}) then null else ${document.linkReason} end` : document.linkReason,
      folderName: sql<string | null>`(select f.name from folder f where f.id = ${document.folderId})`,
      suggestedName: sql<string | null>`(select c.name from client c where c.id = ${document.suggestedClientId}${scope ? sql` and c.owner_id = ${scope.owner}` : sql``})`,
      snippet: f.q?.trim()
        ? sql<string | null>`ts_headline('russian', coalesce(${document.textContent}, ''), websearch_to_tsquery('russian', ${f.q.trim()}), 'MaxFragments=1,MaxWords=18,MinWords=6,StartSel=«,StopSel=»')`
        : sql<string | null>`null`,
    })
    .from(document)
    .leftJoin(client, eq(client.id, document.clientId))
    .leftJoin(user, eq(user.id, document.createdBy))
    .where(and(...where))
    .orderBy(...(rank ? [desc(rank)] : []), desc(document.createdAt))
    .limit(DOCS_LIMIT + 1);
}

/** Folders this person may see; for managers limited to their clients, only those clients' folders. */
export async function listFolders() {
  const [hidden, { currentScope }] = await Promise.all([currentHiddenFolders(), import("@/server/scope")]);
  const scope = await currentScope();
  const where: SQL[] = [];
  if (hidden.length) where.push(notInArray(folder.id, hidden));
  if (scope) where.push(sql`(${folder.clientId} is null or ${folder.clientId} in (select id from client where owner_id = ${scope.owner}))`);
  return db
    .select({
      id: folder.id, name: folder.name, parentId: folder.parentId, kind: folder.kind, clientId: folder.clientId,
      access: folder.access, accessUserIds: folder.accessUserIds, count: sql<number>`count(${document.id})::int`,
    })
    .from(folder)
    .leftJoin(document, and(eq(document.folderId, folder.id), isNull(document.deletedAt)))
    .where(where.length ? and(...where) : undefined)
    .groupBy(folder.id)
    .orderBy(asc(folder.name));
}

export async function suggestedCount() {
  const where: SQL[] = [isNull(document.deletedAt), isNull(document.clientId), sql`${document.suggestedClientId} is not null`];
  const hidden = documentFolderVisible(await currentHiddenFolders());
  if (hidden) where.push(hidden);
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(document).where(and(...where));
  return r.n;
}

export async function listTrash() {
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  const where: SQL[] = [sql`${document.deletedAt} is not null`];
  if (scope) where.push(clientIdVisible(document.clientId, scope.owner)!);
  const hidden = documentFolderVisible(await currentHiddenFolders());
  if (hidden) where.push(hidden);
  return db.select({ id: document.id, title: document.title, size: document.size, deletedAt: document.deletedAt, clientName: client.name })
    .from(document).leftJoin(client, eq(client.id, document.clientId)).where(and(...where)).orderBy(desc(document.deletedAt)).limit(500);
}

export async function getDocument(id: string) {
  const [d] = await db
    .select({ document, clientName: client.name, authorName: user.name })
    .from(document)
    .leftJoin(client, eq(client.id, document.clientId))
    .leftJoin(user, eq(user.id, document.createdBy))
    .where(and(eq(document.id, id), isNull(document.deletedAt)));
  if (!d) return null;
  const versions = await db
    .select({ version: documentVersion, authorName: user.name })
    .from(documentVersion)
    .leftJoin(user, eq(user.id, documentVersion.createdBy))
    .where(eq(documentVersion.documentId, id))
    .orderBy(desc(documentVersion.version));
  const [suggested] = d.document.suggestedClientId
    ? await db.select({ name: client.name, ownerId: client.ownerId }).from(client).where(eq(client.id, d.document.suggestedClientId)) : [];
  const { currentScope } = await import("@/server/scope");
  const scope = await currentScope();
  const foreign = !!scope && !!suggested && suggested.ownerId !== scope.owner;
  return {
    ...d.document, clientName: d.clientName, authorName: d.authorName, versions,
    suggestedName: foreign ? null : suggested?.name ?? null, linkReason: foreign ? null : d.document.linkReason,
  };
}

export async function storageStats() {
  const [r] = await db.select({ files: sql<number>`count(*)::int`, bytes: sql<number>`coalesce(sum(${documentVersion.size}), 0)::bigint` }).from(documentVersion);
  return { files: Number(r?.files ?? 0), bytes: Number(r?.bytes ?? 0) };
}

/** Where a document came from and what it is linked to. */
export async function documentLinks(id: string, sourceRef: string | null, dealId: string | null) {
  const [mail, items, dl] = await Promise.all([
    sourceRef ? db.select({ threadId: mailMessage.threadId, subject: mailMessage.subject, from: mailMessage.fromAddr }).from(mailMessage).where(eq(mailMessage.messageId, sourceRef)).limit(1) : [],
    db.select({ id: inboxItem.id, title: inboxItem.title, status: inboxItem.status }).from(inboxItem).where(sql`${id}::uuid = any(${inboxItem.documentIds})`).limit(5),
    dealId ? db.select({ id: deal.id, title: deal.title }).from(deal).where(eq(deal.id, dealId)) : [],
  ]);
  return { mail: mail[0] ?? null, items, deal: dl[0] ?? null };
}
