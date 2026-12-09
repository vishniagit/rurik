import "server-only";
import { and, eq, isNull, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { billingDoc, calendarEvent, client, deal, document, task } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { hiddenFolderIds } from "@/server/documents/folders";
export { taskVisible } from "@/server/task-visible";

/**
 * When «менеджер видит только своих клиентов» is on, managers are limited to clients they own
 * (and deals they own); admins and observers see everything. Returns the owner id to filter by, or null.
 */
export async function ownerScope(me: { id: string; role: string }): Promise<string | null> {
  if (me.role !== "manager") return null;
  return (await getSetting("security")).value.ownClientsOnly ? me.id : null;
}

/** Scope of the user behind the current request (pages, actions); null outside a request or when unrestricted. */
export async function currentScope(): Promise<{ owner: string; meId: string } | null> {
  try {
    const { getCurrentUser } = await import("@/lib/auth/session");
    const me = await getCurrentUser();
    if (!me) return null;
    const owner = await ownerScope(me);
    return owner ? { owner, meId: me.id } : null;
  } catch {
    return null;
  }
}

/** SQL: client row is visible (use with a join/selection on `client`). */
export const clientVisible = (owner: string | null): SQL | undefined => (owner ? eq(client.ownerId, owner) : undefined);

/** SQL for a column holding a client id: no client, or a client of this owner. */
export const clientIdVisible = (col: PgColumn, owner: string | null): SQL | undefined =>
  owner ? or(isNull(col), sql`${col} in (select id from client where owner_id = ${owner})`) : undefined;

export class ScopeError extends Error {
  constructor() { super("Нет доступа к этому клиенту"); }
}

export async function clientInScope(me: { id: string; role: string }, clientId: string | null | undefined) {
  const owner = await ownerScope(me);
  if (!owner || !clientId) return true;
  const [c] = await db.select({ id: client.id }).from(client).where(and(eq(client.id, clientId), eq(client.ownerId, owner)));
  return !!c;
}

export async function dealInScope(me: { id: string; role: string }, dealId: string | null | undefined) {
  const owner = await ownerScope(me);
  if (!owner || !dealId) return true;
  const [d] = await db.select({ id: deal.id }).from(deal).innerJoin(client, eq(client.id, deal.clientId))
    .where(and(eq(deal.id, dealId), or(eq(deal.ownerId, owner), eq(client.ownerId, owner))));
  return !!d;
}

export async function taskInScope(me: { id: string; role: string }, taskId: string) {
  const [t] = await db.select({ assigneeId: task.assigneeId, clientId: task.clientId, createdBy: task.createdBy, isPrivate: task.isPrivate }).from(task).where(eq(task.id, taskId));
  // Someone else's personal task does not exist for this user, whatever their role.
  if (t?.isPrivate && t.assigneeId !== me.id) return false;
  const owner = await ownerScope(me);
  if (!owner) return true;
  if (!t) return true;
  return t.assigneeId === me.id || t.createdBy === me.id || (await clientInScope(me, t.clientId));
}

/** Same rule as the calendar list: an attendee or the author, or the event's client is in scope. */
export async function eventInScope(me: { id: string; role: string }, eventId: string) {
  const owner = await ownerScope(me);
  if (!owner) return true;
  const [e] = await db.select({ clientId: calendarEvent.clientId, attendeeIds: calendarEvent.attendeeIds, createdBy: calendarEvent.createdBy }).from(calendarEvent).where(eq(calendarEvent.id, eventId));
  if (!e) return true;
  return e.attendeeIds.includes(me.id) || e.createdBy === me.id || (await clientInScope(me, e.clientId));
}

export async function billingInScope(me: { id: string; role: string }, docId: string) {
  const [b] = await db.select({ clientId: billingDoc.clientId }).from(billingDoc).where(eq(billingDoc.id, docId));
  return !b || (await clientInScope(me, b.clientId));
}

export async function documentInScope(me: { id: string; role: string }, docId: string) {
  const [d] = await db.select({ clientId: document.clientId, folderId: document.folderId }).from(document).where(eq(document.id, docId));
  if (!d) return true;
  if (d.folderId && (await hiddenFolderIds(me)).includes(d.folderId)) return false;
  return clientInScope(me, d.clientId);
}
