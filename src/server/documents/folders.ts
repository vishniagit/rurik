/** Client folders, their subfolders, folder access rights and automatic filing. Used by the app and the worker. */
import { and, eq, isNotNull, isNull, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { billingDoc, client, document, folder } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";

export const CLIENTS_ROOT = "Клиенты";

export async function ensureClientsRoot() {
  const find = () => db.select({ id: folder.id }).from(folder).where(eq(folder.kind, "clients")).limit(1);
  let [row] = await find();
  if (!row) {
    await db.insert(folder).values({ name: CLIENTS_ROOT, kind: "clients" }).onConflictDoNothing();
    [row] = await find();
  }
  return row.id;
}

const folderName = (s: string) => s.trim().slice(0, 80) || "Без названия";

/**
 * Attachments of a personal mailbox live in a folder only its owner (and admins) can open, so the folder rights hide
 * them everywhere: lists, search, downloads, the assistant. Auto-filing never moves files out of a custom folder.
 */
export async function ensurePersonalMailFolder(ownerUserId: string, email: string) {
  const name = folderName(`Почта: ${email}`);
  const find = () => db.select({ id: folder.id }).from(folder)
    .where(and(eq(folder.kind, "custom"), isNull(folder.parentId), eq(folder.name, name), eq(folder.access, "users"), sql`${folder.accessUserIds} = array[${ownerUserId}]::text[]`)).limit(1);
  const [row] = await find();
  if (row) return row.id;
  const [made] = await db.insert(folder).values({ name, kind: "custom", access: "users", accessUserIds: [ownerUserId], createdBy: ownerUserId }).returning({ id: folder.id });
  return made.id;
}

export async function ensureClientFolder(clientId: string) {
  const find = () => db.select({ id: folder.id }).from(folder).where(and(eq(folder.kind, "client"), eq(folder.clientId, clientId))).limit(1);
  let [row] = await find();
  if (row) return row.id;
  const [c] = await db.select({ name: client.name }).from(client).where(eq(client.id, clientId));
  if (!c) return null;
  await db.insert(folder).values({ name: folderName(c.name), parentId: await ensureClientsRoot(), kind: "client", clientId }).onConflictDoNothing();
  [row] = await find();
  return row?.id ?? null;
}

export async function ensureCategory(clientId: string, name: string) {
  const parentId = await ensureClientFolder(clientId);
  if (!parentId) return null;
  const find = () => db.select({ id: folder.id }).from(folder).where(and(eq(folder.parentId, parentId), eq(folder.kind, "category"), eq(folder.name, name))).limit(1);
  let [row] = await find();
  if (!row) {
    await db.insert(folder).values({ name, parentId, kind: "category", clientId }).onConflictDoNothing();
    [row] = await find();
  }
  return row?.id ?? null;
}

type Doc = typeof document.$inferSelect;

/** Which subfolder of the client folder a file belongs to. */
export async function categoryFor(d: Pick<Doc, "id" | "title" | "category" | "consultationId" | "contract" | "source">) {
  // `id` is empty for a file that is only being stored.
  const { categories } = (await getSetting("documents")).value;
  const pick = (name: string) => (categories.includes(name) ? name : null);
  const [bill] = d.id ? await db.select({ kind: billingDoc.kind }).from(billingDoc).where(eq(billingDoc.documentId, d.id)).limit(1) : [];
  const title = d.title.toLowerCase();
  return (
    (d.consultationId ? pick("Консультации") : null) ??
    (bill ? pick(bill.kind === "contract" ? "Договоры" : "Счета и акты") : null) ??
    (d.contract ? pick("Договоры") : null) ??
    (d.category ? pick(d.category) : null) ??
    (/догов|соглашени|контракт/.test(title) ? pick("Договоры") : null) ??
    (/(^|[^а-яё])(сч[её]т|акт|кп)([^а-яё]|$)|оплат|квитанц/.test(title) ? pick("Счета и акты") : null) ??
    (d.source === "email" ? pick("Переписка") : null) ??
    pick("Прочее") ?? categories.at(-1) ?? "Прочее"
  );
}

/**
 * Put a file where its client says it belongs. A folder a person made is respected, and so is any subfolder of the
 * right client.
 */
export async function fileDocument(documentId: string, opts: { refile?: boolean } = {}) {
  const [d] = await db.select().from(document).where(eq(document.id, documentId));
  if (!d || d.deletedAt) return;
  const [current] = d.folderId ? await db.select({ kind: folder.kind, clientId: folder.clientId, name: folder.name }).from(folder).where(eq(folder.id, d.folderId)) : [];
  if (current?.kind === "custom") return;
  if (!d.clientId) {
    if (current && (current.kind === "client" || current.kind === "category")) await db.update(document).set({ folderId: null }).where(eq(document.id, d.id));
    return;
  }
  // `refile`: the subfolder chosen while storing was a guess from the name; the reading of the text may know better.
  if (current && current.clientId === d.clientId && !(opts.refile && current.kind === "category")) return;
  if (current?.clientId === d.clientId && !(await getSetting("documents")).value.categories.includes(current.name)) return;
  const target = await ensureCategory(d.clientId, await categoryFor(d));
  if (!target || target === d.folderId) return;
  // Never from a closed folder into a more open one on its own.
  if (current?.clientId === d.clientId && (await isRestricted(d.folderId)) && !(await isRestricted(target))) return;
  await db.update(document).set({ folderId: target }).where(eq(document.id, d.id));
}

async function tree() {
  return db.select({ id: folder.id, parentId: folder.parentId, access: folder.access, users: folder.accessUserIds }).from(folder);
}

/** Closed by its own rule or by a folder above it. */
export async function isRestricted(folderId: string | null | undefined) {
  if (!folderId) return false;
  const all = new Map((await tree()).map((f) => [f.id, f]));
  for (let f = all.get(folderId), n = 0; f && n < 20; f = f.parentId ? all.get(f.parentId) : undefined, n++) if (f.access !== "all") return true;
  return false;
}

/** Closed itself, from above, or holding something closed. */
export async function touchesRestriction(folderId: string) {
  if (await isRestricted(folderId)) return true;
  const all = await tree();
  const inside = (id: string): boolean => all.some((f) => f.parentId === id && (f.access !== "all" || inside(f.id)));
  return inside(folderId);
}

/** What the timeline may say about a file: the name of one in a closed folder stays inside it. */
export const timelineTitle = async (folderId: string | null | undefined, title: string) => ((await isRestricted(folderId)) ? "Файл в закрытой папке" : title);

type Access = { access: "all" | "admins" | "users"; users: string[] };
const strictest = (a: Access, b: Access): Access => {
  if (a.access === "admins" || b.access === "admins") return { access: "admins", users: [] };
  if (a.access === "all") return b;
  if (b.access === "all") return a;
  const users = a.users.filter((u) => b.users.includes(u));
  return users.length ? { access: "users", users } : { access: "admins", users: [] };
};

/** Merging two clients: files go to the matching folders of the remaining one, and nothing becomes more open. */
export async function mergeClientFolders(sourceId: string, targetId: string) {
  await db.update(document).set({ suggestedClientId: targetId }).where(eq(document.suggestedClientId, sourceId));
  const source = await db.select().from(folder).where(and(eq(folder.clientId, sourceId), sql`${folder.kind} in ('client', 'category')`));
  if (!source.length) return;
  const root = source.find((f) => f.kind === "client");
  for (const f of [...source.filter((x) => x.kind === "client"), ...source.filter((x) => x.kind === "category")]) {
    const targetFolder = f.kind === "client" ? await ensureClientFolder(targetId) : await ensureCategory(targetId, f.name);
    if (!targetFolder) continue;
    // A closed source client folder closes what was inside it too.
    const inherited = root && f.kind === "category" ? strictest({ access: f.access, users: f.accessUserIds }, { access: root.access, users: root.accessUserIds }) : { access: f.access, users: f.accessUserIds };
    if (inherited.access !== "all") {
      const [t] = await db.select({ access: folder.access, users: folder.accessUserIds }).from(folder).where(eq(folder.id, targetFolder));
      const next = strictest(inherited, t);
      await db.update(folder).set({ access: next.access, accessUserIds: next.users }).where(eq(folder.id, targetFolder));
    }
    await db.update(document).set({ folderId: targetFolder }).where(eq(document.folderId, f.id));
  }
  await db.delete(folder).where(and(eq(folder.clientId, sourceId), sql`${folder.kind} in ('client', 'category')`));
}

/** Catch up: folders for every client, renamed clients, files that changed hands by any other way. */
export async function syncClientFolders(limit = 500) {
  const rootId = await ensureClientsRoot();
  const missing = await db.select({ id: client.id }).from(client)
    .where(and(isNull(client.deletedAt), sql`not exists (select 1 from folder f where f.kind = 'client' and f.client_id = ${client.id})`)).limit(limit);
  for (const c of missing) await ensureClientFolder(c.id);
  await db.execute(sql`update folder f set name = left(c.name, 80), parent_id = ${rootId} from client c
    where f.kind = 'client' and f.client_id = c.id and (f.name <> left(c.name, 80) or f.parent_id is distinct from ${rootId}::uuid)`);
  const loose = await db.select({ id: document.id }).from(document).leftJoin(folder, eq(folder.id, document.folderId))
    .where(and(
      isNull(document.deletedAt), ne(document.textStatus, "pending"),
      or(
        and(isNotNull(document.clientId), or(isNull(document.folderId), and(ne(folder.kind, "custom"), sql`${folder.clientId} is distinct from ${document.clientId}`))),
        and(isNull(document.clientId), sql`${folder.kind} in ('client', 'category')`),
      ),
    )).limit(limit);
  for (const d of loose) await fileDocument(d.id);
  // Folders of deleted (or merged away) clients disappear once empty.
  await db.execute(sql`delete from folder f using client c where f.kind in ('client', 'category') and f.client_id = c.id and c.deleted_at is not null
    and not exists (select 1 from document d where d.folder_id = f.id or d.folder_id in (select id from folder x where x.parent_id = f.id))`);
  return { folders: missing.length, filed: loose.length };
}

/** Folders this person may not see: restricted ones and everything inside them. */
export async function hiddenFolderIds(me: { id: string; role: string }) {
  if (me.role === "admin") return [] as string[];
  const all = await db.select({ id: folder.id, parentId: folder.parentId, access: folder.access, users: folder.accessUserIds }).from(folder);
  const children = new Map<string, string[]>();
  for (const f of all) if (f.parentId) children.set(f.parentId, [...(children.get(f.parentId) ?? []), f.id]);
  const hidden = new Set<string>();
  const hide = (id: string) => {
    if (hidden.has(id)) return;
    hidden.add(id);
    for (const c of children.get(id) ?? []) hide(c);
  };
  for (const f of all) if (f.access === "admins" || (f.access === "users" && !f.users.includes(me.id))) hide(f.id);
  return [...hidden];
}

/** The same for whoever is behind the current request; nothing is hidden outside a request. */
export async function currentHiddenFolders() {
  try {
    const { getCurrentUser } = await import("@/lib/auth/session");
    const me = await getCurrentUser();
    return me ? hiddenFolderIds(me) : [];
  } catch {
    return [];
  }
}

export const documentFolderVisible = (hidden: string[]): SQL | undefined =>
  hidden.length ? or(isNull(document.folderId), notInArray(document.folderId, hidden)) : undefined;
