import { and, asc, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import { db } from "@/db";
import { client } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { DadataError, findParty } from "@/lib/integrations/dadata";
import { logActivity } from "@/server/activity";

async function key() {
  return (await getSetting("dadata")).secret.apiKey ?? null;
}

/** Fill empty requisites of a client from the registry and record its status. Never overwrites what people typed. */
export async function enrichClientInternal(clientId: string, actorId: string | null, opts: { overwrite?: boolean } = {}) {
  const k = await key();
  if (!k) return { skipped: "no key" } as const;
  const [c] = await db.select().from(client).where(eq(client.id, clientId));
  if (!c?.inn) return { skipped: "no inn" } as const;
  const p = await findParty(c.inn, k);
  if (!p) {
    await db.update(client).set({ registryCheckedAt: new Date() }).where(eq(client.id, clientId));
    return { skipped: "not found" } as const;
  }
  const pick = <T,>(cur: T | null, next: T | null) => (opts.overwrite ? next ?? cur : cur || next);
  const prevStatus = c.registryStatus;
  await db.update(client).set({
    legalName: pick(c.legalName, p.legalName), kpp: pick(c.kpp, p.kpp), ogrn: pick(c.ogrn, p.ogrn), address: pick(c.address, p.address),
    director: pick(c.director, p.director), directorPost: pick(c.directorPost, p.directorPost), okved: pick(c.okved, p.okved),
    registryStatus: p.status, registryCheckedAt: new Date(),
  }).where(eq(client.id, clientId));
  if (prevStatus && prevStatus !== p.status) {
    await logActivity({ clientId, type: "registry_status", summary: `Статус в реестре: ${p.statusLabel}`, actorId });
    if (!p.active) {
      const { notifyUsers } = await import("@/server/notify");
      const { escHtml } = await import("@/lib/html");
      await notifyUsers([c.ownerId], "assigned", `⚠️ Клиент <b>${escHtml(c.name)}</b>: в реестре — «${escHtml(p.statusLabel)}»`, `/clients/${clientId}`).catch(() => undefined);
    }
  }
  return { ok: true, status: p.status } as const;
}

/** Nightly: re-check registry status of clients not checked for 30 days (bounded batch, free plan friendly). */
export async function registryRefreshTick(limit = 200) {
  if (!(await key())) return { skipped: "no key" };
  const stale = new Date(Date.now() - 30 * 86_400_000);
  const rows = await db.select({ id: client.id }).from(client)
    .where(and(isNull(client.deletedAt), isNotNull(client.inn), or(isNull(client.registryCheckedAt), lt(client.registryCheckedAt, stale))))
    .orderBy(asc(client.registryCheckedAt)).limit(limit);
  let n = 0;
  for (const r of rows) {
    try {
      await enrichClientInternal(r.id, null);
      n++;
    } catch (e) {
      if (e instanceof DadataError) break;
    }
  }
  return { checked: n };
}

