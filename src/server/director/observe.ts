import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { observedView, type Observed } from "@/lib/director/observe";
import { admin, allowed, check, context, enabled, state, type Tx } from "./access";

// Cabinets are private. An observer is named, together with each cabinet they may open, in the
// «directorObservers» setting. The administrator role alone gives nothing here, and no form edits the setting.
// Every read runs in a READ ONLY transaction: PostgreSQL itself refuses a write from this path.
const readOnly = { accessMode: "read only" } as const;

export async function observedOwners(viewer: string): Promise<{ id: string; name: string }[]> {
  if (!enabled()) return [];
  const { value } = await getSetting("directorObservers");
  const ids = Object.hasOwn(value.viewers, viewer) ? value.viewers[viewer].filter((id) => id !== viewer) : [];
  if (!ids.length) return [];
  return db
    .select({ id: user.id, name: user.name })
    .from(user)
    .where(and(inArray(user.id, ids), eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))))
    .orderBy(user.name);
}
async function permit(viewer: string, owner: string) {
  await db.transaction((tx: Tx) => admin(tx, viewer), readOnly);
  check((await observedOwners(viewer)).some((o) => o.id === owner), "Нет доступа к этому кабинету.");
}
export async function observe(viewer: string, owner: string, chatId?: string): Promise<Observed> {
  await permit(viewer, owner);
  return observedView(await state(owner, { chatId, readonly: true }));
}
/** Full text of one record. Files themselves are not served to an observer. */
export async function observedRecord(viewer: string, owner: string, id: string) {
  await permit(viewer, owner);
  return db.transaction(async (tx) => {
    await admin(tx, owner);
    const c = await context(tx, owner, await allowed(tx, owner), null, null);
    const m = c.records.find((r) => r.id === id);
    check(m);
    return { body: m.body, version: m.version };
  }, readOnly);
}
