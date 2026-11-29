import "server-only";
import { and, asc, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { client, deal, document, documentVersion, folder, inboxItem, mailMessage, user } from "@/db/schema";

export type DocFilters = { q?: string; folder?: string; clientId?: string; kind?: string };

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
  if (f.folder === "none") where.push(isNull(document.folderId));
  else if (f.folder && /^[0-9a-f-]{36}$/.test(f.folder)) where.push(eq(document.folderId, f.folder));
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
      createdAt: document.createdAt, authorName: user.name, pages: document.pages,
      snippet: f.q?.trim()
        ? sql<string | null>`ts_headline('russian', coalesce(${document.textContent}, ''), websearch_to_tsquery('russian', ${f.q.trim()}), 'MaxFragments=1,MaxWords=18,MinWords=6,StartSel=«,StopSel=»')`
        : sql<string | null>`null`,
    })
    .from(document)
    .leftJoin(client, eq(client.id, document.clientId))
    .leftJoin(user, eq(user.id, document.createdBy))
    .where(and(...where))
    .orderBy(...(rank ? [desc(rank)] : []), desc(document.createdAt))
    .limit(300);
}

export async function listFolders() {
  return db
    .select({ id: folder.id, name: folder.name, parentId: folder.parentId, count: sql<number>`count(${document.id})::int` })
    .from(folder)
    .leftJoin(document, and(eq(document.folderId, folder.id), isNull(document.deletedAt)))
    .groupBy(folder.id)
    .orderBy(asc(folder.name));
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
  return { ...d.document, clientName: d.clientName, authorName: d.authorName, versions };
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
