import "server-only";
import { createHash } from "node:crypto";
import { createDAVClient, type DAVCalendar, type DAVCalendarObject } from "tsdav";
import { and, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, calendarSync, calendarSyncItem } from "@/db/schema";
import { decryptSecret } from "@/lib/secrets";
import { buildIcs, parseIcs, patchIcs } from "./ics";

const WINDOW_PAST = 30 * 86_400_000;
const WINDOW_FUTURE = 365 * 86_400_000;

export async function davClient(serverUrl: string, username: string, password: string) {
  return createDAVClient({ serverUrl, credentials: { username, password }, authMethod: "Basic", defaultAccountType: "caldav" });
}

export function davErrorMessage(e: unknown) {
  if (e instanceof UnsafeUrlError) return e.message;
  const m = (e as Error).message ?? String(e);
  if (/401|Unauthorized|invalid credentials/i.test(m)) return "Сервер не принял логин или пароль приложения";
  if (/ENOTFOUND|EAI_AGAIN/i.test(m)) return "Сервер календаря не найден — проверьте адрес";
  if (/ECONNREFUSED|ETIMEDOUT|fetch failed/i.test(m)) return "Нет связи с сервером календаря";
  if (/cannot find homeUrl|principal/i.test(m)) return "По этому адресу нет CalDAV-календарей";
  if (/^Сервер (не принял|календаря)/.test(m)) return m.slice(0, 200);
  return "Не удалось связаться с сервером календаря";
}

/** Calendars that can hold events (VEVENT). */
export async function listRemoteCalendars(serverUrl: string, username: string, password: string) {
  await assertSafeUrl(serverUrl);
  const c = await davClient(serverUrl, username, password);
  const cals = await c.fetchCalendars();
  const origin = new URL(serverUrl).origin;
  return cals
    // Credentials only ever go to the server the user typed in.
    .filter((k) => new URL(k.url, serverUrl).origin === origin)
    .filter((k) => !k.components || k.components.includes("VEVENT"))
    .map((k) => ({ url: k.url, name: typeof k.displayName === "string" && k.displayName ? k.displayName : k.url.split("/").filter(Boolean).at(-1) ?? k.url }));
}

type Ev = typeof calendarEvent.$inferSelect;
const hashOf = (e: { title: string; startAt: Date; endAt: Date; allDay: boolean; location: string | null; description: string | null }) =>
  createHash("sha1").update([e.title, e.startAt.toISOString(), e.endAt.toISOString(), e.allDay, e.location ?? "", e.description ?? ""].join("|")).digest("hex");

/** One user's two-way sync. Remote wins on conflicts; deletions propagate both ways (but never from an empty or partial listing). */
export async function syncUserCalendar(userId: string) {
  const [cfg] = await db.select().from(calendarSync).where(eq(calendarSync.userId, userId));
  if (!cfg?.enabled || !cfg.calendarUrl) return { skipped: "not configured" as const };
  const { redis } = await import("@/lib/redis");
  const lockKey = `ryurik:caldav:lock:${userId}`;
  if ((await redis().set(lockKey, "1", "EX", 600, "NX").catch(() => "OK")) !== "OK") return { skipped: "busy" as const };
  const stats = { pushed: 0, pulled: 0, updatedRemote: 0, updatedLocal: 0, deletedRemote: 0, deletedLocal: 0 };
  try {
    await assertSafeUrl(cfg.calendarUrl);
    const password = decryptSecret(cfg.passwordEnc);
    const c = await davClient(cfg.serverUrl, cfg.username, password);
    const calendar = { url: cfg.calendarUrl } as DAVCalendar;
    const from = new Date(Date.now() - WINDOW_PAST), to = new Date(Date.now() + WINDOW_FUTURE);
    const objects = await c.fetchCalendarObjects({ calendar, timeRange: { start: from.toISOString(), end: to.toISOString() } });
    const remote = new Map<string, { obj: DAVCalendarObject; ev: ReturnType<typeof parseIcs>[number] }>();
    const remoteUrls = new Set(objects.map((o) => o.url));
    for (const obj of objects) {
      const ev = typeof obj.data === "string" ? parseIcs(obj.data)[0] : undefined;
      if (ev?.uid) remote.set(ev.uid, { obj, ev });
    }
    const items = await db.select().from(calendarSyncItem).where(eq(calendarSyncItem.userId, userId));
    const byUid = new Map(items.map((i) => [i.remoteUid, i]));
    const byEvent = new Map(items.filter((i) => i.eventId).map((i) => [i.eventId!, i]));
    const local = await db.select().from(calendarEvent)
      .where(and(sql`${userId} = any(${calendarEvent.attendeeIds})`, gte(calendarEvent.endAt, from), lte(calendarEvent.startAt, to)));
    const localById = new Map(local.map((e) => [e.id, e]));
    const fieldsOf = (ev: ReturnType<typeof parseIcs>[number]) => ({
      title: ev.summary || "(без названия)", startAt: ev.start,
      // ICS all-day DTEND is exclusive; Рюрик keeps the last day until 23:59.
      endAt: ev.allDay ? new Date(Math.max(ev.start.getTime(), ev.end.getTime() - 60_000)) : ev.end,
      allDay: ev.allDay, location: ev.location, description: ev.description,
    });

    // 1. Remote → local.
    for (const [uid, { obj, ev }] of remote) {
      const item = byUid.get(uid);
      const fields = fieldsOf(ev);
      if (!item) {
        const ownId = /^([0-9a-f-]{36})@ryurik$/.exec(uid)?.[1];
        if (ownId) {
          // A Рюрик event (pushed by this or another user's sync): map it if this user attends, never copy it.
          const [own] = await db.select().from(calendarEvent).where(and(eq(calendarEvent.id, ownId), sql`${userId} = any(${calendarEvent.attendeeIds})`));
          if (own) await db.insert(calendarSyncItem).values({ userId, eventId: own.id, remoteUid: uid, remoteUrl: obj.url, etag: obj.etag ?? null, localHash: hashOf(own), origin: "local" }).onConflictDoNothing();
          continue;
        }
        // Already pulled before (e.g. after reconnecting)? Map instead of duplicating.
        const [prev] = await db.select().from(calendarEvent)
          .where(and(eq(calendarEvent.externalUid, uid), eq(calendarEvent.source, "caldav"), sql`${userId} = any(${calendarEvent.attendeeIds})`)).limit(1);
        const ev2 = prev ?? (await db.insert(calendarEvent).values({ ...fields, attendeeIds: [userId], source: "caldav", externalUid: uid, createdBy: userId }).returning())[0];
        if (prev) await db.update(calendarEvent).set(fields).where(eq(calendarEvent.id, prev.id));
        await db.insert(calendarSyncItem).values({ userId, eventId: ev2.id, remoteUid: uid, remoteUrl: obj.url, etag: obj.etag ?? null, localHash: hashOf({ ...ev2, ...fields }), origin: "remote" }).onConflictDoNothing();
        if (!prev) stats.pulled++;
        continue;
      }
      if (item.detached || !item.eventId) continue;
      if (!item.etag) {
        // We didn't get an ETag back after our PUT: adopt the server's one instead of treating it as a remote edit.
        await db.update(calendarSyncItem).set({ etag: obj.etag ?? null, remoteUrl: obj.url }).where(eq(calendarSyncItem.id, item.id));
        item.etag = obj.etag ?? null;
        continue;
      }
      const le = localById.get(item.eventId);
      if (le && obj.etag && obj.etag !== item.etag) {
        await db.update(calendarEvent).set(fields).where(eq(calendarEvent.id, le.id));
        await (await import("@/server/consulting/service")).syncFromEvent(le.id);
        await db.update(calendarSyncItem).set({ etag: obj.etag, remoteUrl: obj.url, localHash: hashOf({ ...le, ...fields }) }).where(eq(calendarSyncItem.id, item.id));
        localById.set(le.id, { ...le, ...fields });
        item.localHash = hashOf({ ...le, ...fields });
        stats.updatedLocal++;
      }
    }
    // 2. Remote deletions — only from a believable listing, and each one confirmed with a direct GET (404).
    const tracked = items.filter((i) => !i.detached && i.eventId && localById.has(i.eventId));
    const missing = tracked.filter((i) => !remote.has(i.remoteUid) && !(i.remoteUrl && remoteUrls.has(i.remoteUrl)));
    const believable = objects.length > 0 && missing.length <= Math.max(3, tracked.length / 2);
    for (const item of believable ? missing : []) {
      if (!item.remoteUrl || (await remoteStatus(item.remoteUrl, cfg.username, password)) !== 404) continue;
      const le = localById.get(item.eventId!)!;
      if (item.origin === "remote" && le.source === "caldav") {
        await db.delete(calendarEvent).where(eq(calendarEvent.id, le.id));
        await db.delete(calendarSyncItem).where(eq(calendarSyncItem.id, item.id));
        localById.delete(le.id);
        stats.deletedLocal++;
      } else {
        // The person removed a Рюрик event from their calendar: don't push it back.
        await db.update(calendarSyncItem).set({ detached: true, remoteUrl: null }).where(eq(calendarSyncItem.id, item.id));
        item.detached = true;
      }
    }
    // 3. Local → remote.
    for (const e of localById.values()) {
      const item = byEvent.get(e.id);
      if (!item) {
        if (e.source === "caldav") continue; // came from an external calendar — not ours to push
        const uid = `${e.id}@ryurik`;
        const res = await c.createCalendarObject({ calendar, filename: `ryurik-${e.id}.ics`, iCalString: buildIcs("Рюрик", [{ ...e, uid }]) });
        if (res.status === 412) continue; // already there (another run) — mapped on the next pull
        if (!res.ok) throw new Error(`Сервер не принял событие (${res.status})`);
        const url = new URL(`ryurik-${e.id}.ics`, calendar.url.endsWith("/") ? calendar.url : `${calendar.url}/`).toString();
        await db.insert(calendarSyncItem).values({ userId, eventId: e.id, remoteUid: uid, remoteUrl: url, etag: res.headers.get("etag"), localHash: hashOf(e), origin: "local" }).onConflictDoNothing();
        stats.pushed++;
      } else if (!item.detached && item.remoteUrl && item.localHash !== hashOf(e)) {
        let data: string | null;
        if (item.origin === "remote") {
          // Keep the external event intact (attendees, alarms…); recurring ones are not edited from Рюрик.
          const src = remote.get(item.remoteUid)?.obj.data;
          data = typeof src === "string" ? patchIcs(src, e) : null;
          if (!data) {
            await db.update(calendarSyncItem).set({ localHash: hashOf(e) }).where(eq(calendarSyncItem.id, item.id));
            continue;
          }
        } else data = buildIcs("Рюрик", [{ ...e, uid: item.remoteUid }]);
        const res = await c.updateCalendarObject({ calendarObject: { url: item.remoteUrl, data, etag: item.etag ?? undefined } });
        if (res.status === 412) continue; // changed remotely in the meantime — next sync pulls it
        if (!res.ok) throw new Error(`Сервер не принял изменение (${res.status})`);
        await db.update(calendarSyncItem).set({ etag: res.headers.get("etag"), localHash: hashOf(e) }).where(eq(calendarSyncItem.id, item.id));
        stats.updatedRemote++;
      }
    }
    // 4. Local deletions (event gone or the user is no longer an attendee).
    const gone = items.filter((i) => i.eventId && !i.detached && i.remoteUrl && !localById.has(i.eventId));
    if (gone.length) {
      const still = await db.select({ id: calendarEvent.id }).from(calendarEvent)
        .where(and(inArray(calendarEvent.id, gone.map((g) => g.eventId!)), sql`${userId} = any(${calendarEvent.attendeeIds})`));
      const stillIds = new Set(still.map((x) => x.id));
      for (const g of gone) {
        if (stillIds.has(g.eventId!)) continue; // just outside the window
        if (g.origin === "local") await c.deleteCalendarObject({ calendarObject: { url: g.remoteUrl!, etag: g.etag ?? undefined } }).catch(() => undefined);
        await db.delete(calendarSyncItem).where(eq(calendarSyncItem.id, g.id));
        stats.deletedRemote++;
      }
    }
    const summary = `↓ ${stats.pulled + stats.updatedLocal}, ↑ ${stats.pushed + stats.updatedRemote}, удалено ${stats.deletedLocal + stats.deletedRemote}`;
    await db.update(calendarSync).set({ lastSyncAt: new Date(), lastError: null, lastStats: summary }).where(eq(calendarSync.userId, userId));
    return stats;
  } catch (e) {
    await db.update(calendarSync).set({ lastSyncAt: new Date(), lastError: davErrorMessage(e) }).where(eq(calendarSync.userId, userId));
    throw e;
  } finally {
    await redis().del(lockKey).catch(() => undefined);
  }
}

async function remoteStatus(url: string, username: string, password: string) {
  try {
    await assertSafeUrl(url);
    const r = await fetch(url, { method: "GET", redirect: "manual", headers: { authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` }, signal: AbortSignal.timeout(15_000) });
    return r.status;
  } catch {
    return 0;
  }
}

/** SSRF guard: https to public addresses only (tests may use a local server). */
export async function assertSafeUrl(raw: string) {
  const u = new URL(raw);
  const local = process.env.RYURIK_E2E === "1" || process.env.CALDAV_ALLOW_PRIVATE === "1";
  if (u.protocol !== "https:" && !(local && u.protocol === "http:")) throw new UnsafeUrlError("Нужен адрес https://");
  if (local) return;
  const { lookup } = await import("node:dns/promises");
  const addrs = await lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new UnsafeUrlError("Сервер календаря не найден — проверьте адрес");
  for (const a of addrs) if (isPrivate(a.address)) throw new UnsafeUrlError("Адрес календаря указывает во внутреннюю сеть — так нельзя");
}
export class UnsafeUrlError extends Error {}

function isPrivate(ip: string) {
  if (ip.includes(":")) return /^(::1|::|f[cd]|fe[89ab]|::ffff:(10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\.)/i.test(ip);
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
}

export async function syncAllCalendars() {
  const rows = await db.select({ userId: calendarSync.userId }).from(calendarSync).where(eq(calendarSync.enabled, true));
  let ok = 0, failed = 0;
  for (const r of rows) {
    try {
      await syncUserCalendar(r.userId);
      ok++;
    } catch {
      failed++;
    }
  }
  return { ok, failed };
}

export type { Ev };
