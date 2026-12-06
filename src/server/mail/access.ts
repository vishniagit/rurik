import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailMessage, mailThread } from "@/db/schema";

type Me = { id: string; role: string };

/** Mailboxes this user may see: shared ones and their own personal ones (admins see all). */
export async function visibleAccountIds(me: Me): Promise<string[]> {
  const rows = await db.select({ id: mailAccount.id }).from(mailAccount)
    .where(me.role === "admin" ? undefined : or(isNull(mailAccount.ownerUserId), eq(mailAccount.ownerUserId, me.id)));
  return rows.map((r) => r.id);
}

export async function canSeeThread(me: Me, threadId: string) {
  const ids = await visibleAccountIds(me);
  if (!ids.length) return false;
  const [t] = await db.select({ id: mailThread.id, clientId: mailThread.clientId }).from(mailThread).where(and(eq(mailThread.id, threadId), inArray(mailThread.accountId, ids)));
  if (!t) return false;
  const { clientInScope } = await import("@/server/scope");
  return clientInScope(me, t.clientId);
}

export async function canSeeMessage(me: Me, messageId: string) {
  const ids = await visibleAccountIds(me);
  if (!ids.length) return false;
  const [m] = await db.select({ id: mailMessage.id, clientId: mailMessage.clientId }).from(mailMessage).where(and(eq(mailMessage.id, messageId), inArray(mailMessage.accountId, ids)));
  if (!m) return false;
  const { clientInScope } = await import("@/server/scope");
  return clientInScope(me, m.clientId);
}
