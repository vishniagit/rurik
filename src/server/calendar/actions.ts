"use server";

import { clientInScope, dealInScope, eventInScope } from "@/server/scope";

import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { calendarEvent, calendarFeedToken, document, documentVersion } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { getSetting, setSetting } from "@/lib/settings/store";
import { moscowToUtc } from "@/lib/validation/crm";
import { audit, logActivity } from "@/server/activity";
import { notifyUsers } from "@/server/notify";
import { storagePath } from "@/server/documents/storage";
import { parseIcs } from "./ics";
import { isConsultationEvent, syncFromEvent } from "@/server/consulting/service";
import { escHtml } from "@/lib/html";

type R = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; url?: string };
const rv = (clientId?: string | null) => { revalidatePath("/calendar"); revalidatePath("/deals", "layout"); if (clientId) revalidatePath(`/clients/${clientId}`); };

const eventSchema = z.object({
  title: z.string().trim().min(1, "Название события").max(300),
  date: z.iso.date("Дата"),
  endDate: z.preprocess((v) => (v === "" ? undefined : v), z.iso.date().optional()),
  start: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
  end: z.preprocess((v) => (v === "" ? undefined : v), z.string().regex(/^\d{2}:\d{2}$/).optional()),
  allDay: z.preprocess((v) => v === "true" || v === "on", z.boolean()),
  location: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(300).optional()),
  description: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(5000).optional()),
  clientId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  dealId: z.preprocess((v) => (v === "" ? undefined : v), z.uuid().optional()),
  attendeeIds: z.preprocess((v) => (typeof v === "string" && v ? v.split(",") : []), z.array(z.string())),
  remindMinutes: z.preprocess((v) => (v === "" || v === "none" ? null : Number(v)), z.number().int().min(0).max(10080).nullable()),
  color: z.preprocess((v) => (v === "" || v === "auto" ? undefined : v), z.string().max(20).optional()),
});

export async function saveEvent(id: string | null, form: FormData): Promise<R> {
  const me = await requireWriter();
  const parsed = eventSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const d = parsed.data;
  if (d.clientId && !(await clientInScope(me, d.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  if (d.dealId && !(await dealInScope(me, d.dealId))) return { ok: false, error: "Нет доступа к этой сделке" };
  if (id && !(await eventInScope(me, id))) return { ok: false, error: "Нет доступа к этому событию" };
  const startAt = d.allDay ? moscowToUtc(d.date, "00:00") : moscowToUtc(d.date, d.start ?? "10:00");
  let endAt = d.allDay ? moscowToUtc(d.endDate ?? d.date, "23:59") : moscowToUtc(d.endDate ?? d.date, d.end ?? d.start ?? "11:00");
  if (endAt <= startAt) endAt = new Date(startAt.getTime() + ((await getSetting("calendar")).value.defaultDurationMin) * 60_000);
  const attendees = [...new Set([me.id, ...d.attendeeIds])];
  const values = {
    title: d.title, startAt, endAt, allDay: d.allDay, location: d.location ?? null, description: d.description ?? null,
    clientId: d.clientId ?? null, dealId: d.dealId ?? null, attendeeIds: attendees, remindMinutes: d.remindMinutes, color: d.color ?? null, remindedAt: null,
  };
  if (id) {
    await db.update(calendarEvent).set(values).where(eq(calendarEvent.id, id));
    await syncFromEvent(id);
  }
  else {
    await db.insert(calendarEvent).values({ ...values, createdBy: me.id });
    const when = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", ...(d.allDay ? {} : { hour: "2-digit", minute: "2-digit" }) }).format(startAt);
    if (values.clientId) await logActivity({ clientId: values.clientId, dealId: values.dealId, type: "event", summary: `${d.title} — ${when}`, actorId: me.id });
    await notifyUsers(attendees.filter((a) => a !== me.id), "assigned", `📅 ${escHtml(me.name)} пригласил(а) вас: <b>${escHtml(d.title)}</b> — ${when}`, "/calendar");
  }
  rv(values.clientId);
  return { ok: true, message: id ? "Событие сохранено" : "Событие создано" };
}

export async function moveEvent(id: string, startIso: string): Promise<R> {
  const me = await requireWriter();
  if (!(await eventInScope(me, id))) return { ok: false, error: "Нет доступа к этому событию" };
  const [e] = await db.select().from(calendarEvent).where(eq(calendarEvent.id, id));
  if (!e) return { ok: false, error: "Событие не найдено" };
  if (e.source === "caldav") return { ok: false, error: "Событие из внешнего календаря меняется там" };
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return { ok: false, error: "Неверное время" };
  const dur = e.endAt.getTime() - e.startAt.getTime();
  await db.update(calendarEvent).set({ startAt: start, endAt: new Date(start.getTime() + dur), remindedAt: null }).where(eq(calendarEvent.id, id));
  await syncFromEvent(id);
  rv(e.clientId);
  return { ok: true };
}

/** Drag the bottom edge of an event: a new end (at least 15 minutes after the start). A consultation follows. */
export async function resizeEvent(id: string, endIso: string): Promise<R> {
  const me = await requireWriter();
  if (!(await eventInScope(me, id))) return { ok: false, error: "Нет доступа к этому событию" };
  const [e] = await db.select().from(calendarEvent).where(eq(calendarEvent.id, id));
  if (!e) return { ok: false, error: "Событие не найдено" };
  if (e.source === "caldav") return { ok: false, error: "Событие из внешнего календаря меняется там" };
  const end = new Date(endIso);
  if (Number.isNaN(end.getTime()) || end.getTime() - e.startAt.getTime() < 15 * 60_000) return { ok: false, error: "Слишком короткое событие" };
  await db.update(calendarEvent).set({ endAt: end, remindedAt: null }).where(eq(calendarEvent.id, id));
  await syncFromEvent(id);
  rv(e.clientId);
  return { ok: true };
}

export async function deleteEvent(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await eventInScope(me, id))) return { ok: false, error: "Нет доступа к этому событию" };
  if (await isConsultationEvent(id)) return { ok: false, error: "Это консультация — отмените её в разделе «Консультации»" };
  const [e] = await db.delete(calendarEvent).where(eq(calendarEvent.id, id)).returning({ title: calendarEvent.title, clientId: calendarEvent.clientId });
  await audit(me.id, "event.delete", "calendar_event", id, { title: e?.title });
  rv(e?.clientId);
  return { ok: true, message: "Событие удалено" };
}

/** Import VEVENTs from an .ics attachment (calendar invitation) stored in documents. */
export async function importIcsDocument(documentId: string, clientId?: string | null): Promise<R> {
  const me = await requireWriter();
  if (!(await (await import("@/server/scope")).documentInScope(me, documentId))) return { ok: false, error: "Нет доступа к этому файлу" };
  if (clientId && !(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [row] = await db.select({ v: documentVersion }).from(document)
    .innerJoin(documentVersion, and(eq(documentVersion.documentId, document.id), eq(documentVersion.version, document.version)))
    .where(eq(document.id, documentId));
  if (!row) return { ok: false, error: "Файл не найден" };
  const events = parseIcs(await readFile(storagePath(row.v.storageKey), "utf8"));
  if (!events.length) return { ok: false, error: "В файле нет событий" };
  const remind = (await getSetting("calendar")).value.defaultRemindMinutes;
  for (const ev of events) {
    if (ev.uid) {
      const [dup] = await db.select({ id: calendarEvent.id, attendeeIds: calendarEvent.attendeeIds, clientId: calendarEvent.clientId }).from(calendarEvent).where(eq(calendarEvent.externalUid, ev.uid));
      if (dup) {
        // Someone else's event with the same invitation: only its participants (or those who see its client) may update it.
        if (!(await eventInScope(me, dup.id))) continue;
        await db.update(calendarEvent).set({
          title: ev.summary, startAt: ev.start, endAt: ev.end, allDay: ev.allDay, location: ev.location, description: ev.description,
          attendeeIds: [...new Set([...dup.attendeeIds, me.id])], clientId: dup.clientId ?? clientId ?? null,
        }).where(eq(calendarEvent.id, dup.id));
        continue;
      }
    }
    await db.insert(calendarEvent).values({
      title: ev.summary, startAt: ev.start, endAt: ev.end, allDay: ev.allDay, location: ev.location, description: ev.description,
      externalUid: ev.uid, source: "ics", clientId: clientId ?? null, attendeeIds: [me.id], remindMinutes: remind, createdBy: me.id,
    });
  }
  rv(clientId);
  return { ok: true, message: events.length === 1 ? "Событие добавлено в календарь" : `Добавлено событий: ${events.length}` };
}

export async function calendarFeedUrl(regenerate = false): Promise<R> {
  const me = await requireUser();
  let [row] = await db.select().from(calendarFeedToken).where(eq(calendarFeedToken.userId, me.id));
  if (!row || regenerate) {
    const token = randomBytes(24).toString("base64url");
    [row] = await db.insert(calendarFeedToken).values({ userId: me.id, token })
      .onConflictDoUpdate({ target: calendarFeedToken.userId, set: { token, createdAt: new Date() } }).returning();
  }
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return { ok: true, url: `${base}/api/calendar/feed/${row.token}.ics` };
}

const calSettingsSchema = z.object({
  defaultRemindMinutes: z.coerce.number().int().min(0).max(10080),
  dayStartHour: z.coerce.number().int().min(0).max(12),
  dayEndHour: z.coerce.number().int().min(13).max(24),
  defaultDurationMin: z.coerce.number().int().min(5).max(600),
});

export async function saveCalendarSettings(form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const parsed = calSettingsSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await setSetting("calendar", parsed.data, {}, me.id);
  revalidatePath("/settings/calendar");
  revalidatePath("/calendar");
  return { ok: true, message: "Настройки календаря сохранены" };
}
