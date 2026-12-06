import "server-only";
import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import {
  billingDoc, calendarEvent, client, consultation, consultationType, servicePackage, task, user,
  type ConsultationFormat, type ConsultationStatus, type VatRate,
} from "@/db/schema";
import { billAmount, formatMinutes } from "@/lib/consulting/labels";
import { escHtml } from "@/lib/html";
import { parseTaskText } from "@/lib/ru-date";
import { getSetting } from "@/lib/settings/store";
import { moscowToUtc } from "@/lib/validation/crm";
import { logActivity } from "@/server/activity";
import { addDays, createBillingDocRow, renderBillingDoc, todayMsk } from "@/server/billing/service";

const fmtWhen = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(d);
const dateMsk = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(d);

export type ConsultationInput = {
  clientId: string; dealId?: string | null; typeId?: string | null; consultantId: string; startAt: Date; durationMin?: number | null;
  format?: ConsultationFormat; location?: string | null; topic?: string | null; price?: number | null; billable?: boolean;
};

async function syncEvent(c: typeof consultation.$inferSelect) {
  const values = {
    title: `Консультация: ${c.topic}`.slice(0, 300), location: c.location, startAt: c.startAt, endAt: new Date(c.startAt.getTime() + c.durationMin * 60_000),
    allDay: false, clientId: c.clientId, dealId: c.dealId, attendeeIds: c.consultantId ? [c.consultantId] : [],
  };
  if (c.status === "cancelled") {
    if (c.calendarEventId) await db.delete(calendarEvent).where(eq(calendarEvent.id, c.calendarEventId));
    return;
  }
  if (c.calendarEventId) {
    await db.update(calendarEvent).set({ ...values, remindedAt: c.startAt > new Date() ? null : undefined }).where(eq(calendarEvent.id, c.calendarEventId));
  } else {
    const [e] = await db.insert(calendarEvent).values({ ...values, createdBy: c.createdBy }).returning({ id: calendarEvent.id });
    await db.update(consultation).set({ calendarEventId: e.id }).where(eq(consultation.id, c.id));
  }
}

/** The company's VAT rate, for sessions without a consultation type (a type carries its own). */
export async function companyVat(): Promise<VatRate> {
  const c = (await getSetting("company")).value;
  return c.vatMode === "vat" ? (c.vatRate as VatRate) : null;
}

export async function createConsultation(input: ConsultationInput, actorId: string) {
  const [type] = input.typeId ? await db.select().from(consultationType).where(eq(consultationType.id, input.typeId)) : [];
  const crm = (await getSetting("crm")).value;
  const durationMin = input.durationMin || type?.durationMin || 60;
  const [row] = await db.insert(consultation).values({
    clientId: input.clientId, dealId: input.dealId ?? null, typeId: type?.id ?? null, consultantId: input.consultantId, startAt: input.startAt, durationMin,
    format: input.format ?? crm.defaultFormat, location: input.location ?? null, topic: (input.topic?.trim() || type?.name || "Консультация").slice(0, 300),
    billable: input.billable ?? true, price: String(input.price ?? Number(type?.price ?? 0)), vatRate: type ? type.vatRate : await companyVat(), createdBy: actorId,
  }).returning();
  await syncEvent(row);
  await logActivity({ clientId: row.clientId, dealId: row.dealId, type: "consultation", summary: `Запланирована консультация «${row.topic}» на ${fmtWhen(row.startAt)}`, refType: "consultation", refId: row.id, actorId });
  if (row.consultantId && row.consultantId !== actorId) {
    const { notifyUsers } = await import("@/server/notify");
    await notifyUsers([row.consultantId], "assigned", `🗓 Вам назначена консультация: <b>${escHtml(row.topic)}</b>\n${fmtWhen(row.startAt)}`, `/consultations/${row.id}`);
  }
  return row;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = typeof consultation.$inferSelect;
const spentMinutes = sql<number>`coalesce(sum(coalesce(${consultation.packageMinutes}, ${consultation.durationMin})), 0)::int`;

/**
 * Charge a held (or paid no-show) session to a prepaid package, or free it. A package that cannot cover the whole
 * session gives what it has; the rest stays to be invoiced. Returns the row and the packages whose balance changed.
 */
async function chargePackage(tx: Tx, row: Row) {
  // One at a time per client: two sessions must not take the same remaining minutes.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`consult-pkg:${row.clientId}`}))`);
  let packageId: string | null = null;
  let packageMinutes: number | null = null;
  if (row.billable && (row.status === "done" || row.status === "no_show")) {
    const on = dateMsk(row.startAt);
    const packs = await tx.select().from(servicePackage).where(eq(servicePackage.clientId, row.clientId))
      .orderBy(sql`${servicePackage.validUntil} asc nulls last`, asc(servicePackage.createdAt));
    // The package it already uses stays first, whatever has happened to it since.
    const usable = [
      ...packs.filter((p) => p.id === row.packageId),
      ...packs.filter((p) => p.id !== row.packageId && p.status !== "cancelled" && (!p.validUntil || p.validUntil >= on)),
    ];
    for (const p of usable) {
      const [{ n }] = await tx.select({ n: spentMinutes }).from(consultation)
        .where(and(eq(consultation.packageId, p.id), inArray(consultation.status, ["done", "no_show"]), ne(consultation.id, row.id)));
      const left = p.minutesTotal - n;
      if (left > 0) {
        packageId = p.id;
        packageMinutes = Math.min(left, row.durationMin);
        break;
      }
    }
  }
  const [updated] = await tx.update(consultation).set({ packageId, packageMinutes }).where(eq(consultation.id, row.id)).returning();
  return { row: updated, changed: [...new Set([row.packageId, packageId].filter((x): x is string => !!x))] };
}

/** Returns null when the session is already invoiced. */
export async function updateConsultation(id: string, patch: Partial<Omit<ConsultationInput, "clientId">>) {
  const set: Partial<typeof consultation.$inferInsert> = {};
  if (patch.dealId !== undefined) set.dealId = patch.dealId;
  if (patch.consultantId) set.consultantId = patch.consultantId;
  if (patch.startAt) set.startAt = patch.startAt;
  if (patch.durationMin) set.durationMin = patch.durationMin;
  if (patch.format) set.format = patch.format;
  if (patch.location !== undefined) set.location = patch.location;
  if (patch.topic?.trim()) set.topic = patch.topic.trim().slice(0, 300);
  if (patch.price != null) set.price = String(patch.price);
  if (patch.billable !== undefined) set.billable = patch.billable;
  const fallbackVat = await companyVat();
  const result = await db.transaction(async (tx) => {
    const [before] = await tx.select().from(consultation).where(and(eq(consultation.id, id), isNull(consultation.billingDocId))).for("update");
    if (!before) return null;
    if (patch.typeId !== undefined && patch.typeId !== before.typeId) {
      const [type] = patch.typeId ? await tx.select().from(consultationType).where(eq(consultationType.id, patch.typeId)) : [];
      set.typeId = type?.id ?? null;
      set.vatRate = type ? type.vatRate : fallbackVat;
    }
    const [updated] = Object.keys(set).length ? await tx.update(consultation).set(set).where(eq(consultation.id, id)).returning() : [before];
    return updated.status === "done" || updated.status === "no_show" ? chargePackage(tx, updated) : { row: updated, changed: [] as string[] };
  });
  if (!result) return null;
  await syncEvent(result.row);
  for (const p of result.changed) await recalcPackage(p);
  return result.row;
}

/** The calendar event of a planned session was moved: the session follows it. */
export async function syncFromEvent(eventId: string) {
  const [e] = await db.select({ startAt: calendarEvent.startAt, endAt: calendarEvent.endAt, allDay: calendarEvent.allDay }).from(calendarEvent).where(eq(calendarEvent.id, eventId));
  if (!e || e.allDay) return;
  const durationMin = Math.min(1440, Math.max(5, Math.round((e.endAt.getTime() - e.startAt.getTime()) / 60_000)));
  await db.update(consultation).set({ startAt: e.startAt, durationMin })
    .where(and(eq(consultation.calendarEventId, eventId), eq(consultation.status, "planned"), isNull(consultation.billingDocId)));
}

export async function isConsultationEvent(eventId: string) {
  const [c] = await db.select({ id: consultation.id }).from(consultation).where(eq(consultation.calendarEventId, eventId)).limit(1);
  return !!c;
}

/** Minutes already spent from packages: held sessions plus paid no-shows. */
export async function packageUsage(ids: string[]) {
  const used = new Map<string, number>();
  if (!ids.length) return used;
  const rows = await db.select({ id: consultation.packageId, sum: spentMinutes }).from(consultation)
    .where(and(inArray(consultation.packageId, ids), inArray(consultation.status, ["done", "no_show"]))).groupBy(consultation.packageId);
  for (const r of rows) if (r.id) used.set(r.id, r.sum);
  return used;
}

export async function recalcPackage(id: string) {
  const [p] = await db.select().from(servicePackage).where(eq(servicePackage.id, id));
  if (!p || p.status === "cancelled") return;
  const remaining = p.minutesTotal - ((await packageUsage([id])).get(id) ?? 0);
  const expired = !!p.validUntil && p.validUntil < todayMsk();
  const status = remaining <= 0 ? "used" : expired ? "expired" : "active";
  const low = (await getSetting("crm")).value.lowPackageMinutes;
  const notify = status !== "expired" && remaining <= low && !p.lowNotifiedAt;
  await db.update(servicePackage).set({ status, ...(notify ? { lowNotifiedAt: new Date() } : remaining > low ? { lowNotifiedAt: null } : {}) }).where(eq(servicePackage.id, id));
  if (notify) {
    const [c] = await db.select({ name: client.name, ownerId: client.ownerId }).from(client).where(eq(client.id, p.clientId));
    const { notifyUsers, adminIds } = await import("@/server/notify");
    await notifyUsers(c?.ownerId ? [c.ownerId] : await adminIds(), "money",
      `⏳ Абонемент заканчивается: <b>${escHtml(c?.name ?? "")}</b>\n«${escHtml(p.title)}» — осталось ${formatMinutes(Math.max(0, remaining))}`, `/clients/${p.clientId}`);
  }
  return { remaining, status };
}

/** Mark a session held (or a no-show): charge a package if there is one, save results, plan the next step. */
export async function finishConsultation(id: string, input: {
  status: Extract<ConsultationStatus, "done" | "no_show">; summary?: string | null; nextSteps?: string | null; durationMin?: number | null;
  createTask?: boolean; billable?: boolean;
}, actorId: string) {
  const crm = (await getSetting("crm")).value;
  const result = await db.transaction(async (tx) => {
    // Locked: an invoice being made right now finishes first, and then this does nothing.
    const [before] = await tx.select().from(consultation).where(and(eq(consultation.id, id), isNull(consultation.billingDocId))).for("update");
    if (!before || before.status === "cancelled") return null;
    const billable = input.billable ?? (input.status === "no_show" ? crm.noShowBillable : before.billable);
    const [updated] = await tx.update(consultation).set({
      status: input.status, billable,
      summary: input.summary?.trim() || before.summary, nextSteps: input.nextSteps?.trim() || before.nextSteps, durationMin: input.durationMin || before.durationMin,
    }).where(eq(consultation.id, id)).returning();
    return { before, ...(await chargePackage(tx, updated)) };
  });
  if (!result) return null;
  const { before, row, changed } = result;
  await syncEvent(row);
  await logActivity({
    clientId: row.clientId, dealId: row.dealId, type: "consultation",
    summary: input.status === "done" ? `Проведена консультация «${row.topic}» (${formatMinutes(row.durationMin)})${row.summary ? `: ${row.summary}` : ""}` : `Клиент не пришёл на консультацию «${row.topic}»`,
    refType: "consultation", refId: row.id, actorId,
  });
  let taskId: string | null = null;
  if (input.createTask && input.nextSteps?.trim() && row.status === "done" && before.status === "planned") {
    const p = parseTaskText(input.nextSteps);
    const [t] = await db.insert(task).values({
      title: p.title.slice(0, 300), description: `По итогам консультации «${row.topic}»`, dueAt: p.date ? moscowToUtc(p.date, p.time ?? "23:59") : null, dueHasTime: !!(p.date && p.time),
      assigneeId: row.consultantId ?? actorId, clientId: row.clientId, dealId: row.dealId, createdBy: actorId,
    }).returning({ id: task.id });
    taskId = t.id;
  }
  let balance: Awaited<ReturnType<typeof recalcPackage>>;
  for (const p of changed) {
    const r = await recalcPackage(p);
    if (p === row.packageId) balance = r;
  }
  /** Minutes the package could not cover. */
  const overflow = row.packageId ? Math.max(0, row.durationMin - (row.packageMinutes ?? row.durationMin)) : 0;
  const unpriced = row.billable && Number(row.price) <= 0 && (!row.packageId || overflow > 0);
  return { row, taskId, balance, overflow, unpriced };
}

export async function cancelConsultation(id: string, actorId: string) {
  const [before] = await db.select().from(consultation).where(and(eq(consultation.id, id), isNull(consultation.billingDocId)));
  if (!before) return null;
  const [row] = await db.update(consultation).set({ status: "cancelled", packageId: null, packageMinutes: null }).where(and(eq(consultation.id, id), isNull(consultation.billingDocId))).returning();
  if (!row) return null;
  await syncEvent(row);
  if (before.packageId) await recalcPackage(before.packageId);
  await logActivity({ clientId: row.clientId, dealId: row.dealId, type: "consultation", summary: `Отменена консультация «${row.topic}» (${fmtWhen(row.startAt)})`, refType: "consultation", refId: row.id, actorId });
  return row;
}

/** Held, billable, not (fully) covered by a package and not yet invoiced. */
const unbilledWhere = and(
  inArray(consultation.status, ["done", "no_show"]), eq(consultation.billable, true), isNull(consultation.billingDocId), sql`${consultation.price} > 0`,
  or(isNull(consultation.packageId), sql`${consultation.packageMinutes} < ${consultation.durationMin}`),
);

export async function billConsultations(clientId: string, userId: string) {
  // The invoice and the link from its sessions commit together; the PDF is made afterwards (soffice is slow and may fail).
  const made = await db.transaction(async (tx) => {
    // Lock per client: two clicks must not invoice the same sessions twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`consult-bill:${clientId}`}))`);
    const rows = await tx.select().from(consultation).where(and(eq(consultation.clientId, clientId), unbilledWhere)).orderBy(asc(consultation.startAt)).for("update");
    if (!rows.length) return null;
    const billing = (await getSetting("billing")).value;
    const date = todayMsk();
    const input = {
      kind: "invoice" as const, clientId, date, dueDate: addDays(date, billing.dueDays), userId,
      lines: rows.map((r) => ({
        name: `Консультация «${r.topic}» ${dateMsk(r.startAt).split("-").reverse().join(".")} (${r.packageId ? `сверх абонемента ${formatMinutes(r.durationMin - (r.packageMinutes ?? r.durationMin))} из ` : ""}${formatMinutes(r.durationMin)})`,
        unit: "усл.", qty: 1, price: billAmount(r), discountPct: 0, vatRate: r.vatRate as VatRate,
      })),
    };
    const invoiceId = await createBillingDocRow(tx, input);
    await tx.update(consultation).set({ billingDocId: invoiceId }).where(inArray(consultation.id, rows.map((r) => r.id)));
    return { invoiceId, count: rows.length };
  });
  if (!made) return null;
  const pdfError = await renderBillingDoc(made.invoiceId, userId).then(() => null, (e: Error) => {
    console.error("billing render failed", made.invoiceId, e);
    return e.message;
  });
  return { ...made, pdfError };
}

/** A cancelled or deleted invoice frees its sessions to be invoiced again. Returns a warning if it paid for a package. */
export async function releaseFromInvoice(billingDocId: string) {
  await db.update(consultation).set({ billingDocId: null }).where(eq(consultation.billingDocId, billingDocId));
  const packs = await db.select({ title: servicePackage.title }).from(servicePackage)
    .where(and(eq(servicePackage.billingDocId, billingDocId), ne(servicePackage.status, "cancelled")));
  return packs.length ? `Это был счёт за абонемент «${packs[0].title}»: абонемент действует — отмените его в карточке клиента, если он не оплачен` : null;
}

export type ConsultationFilter = { view?: "upcoming" | "past" | "unbilled" | "all"; consultantId?: string; clientId?: string; scopeOwner?: string | null; meId?: string };

export async function listConsultations(f: ConsultationFilter, limit = 300) {
  const where: SQL[] = [];
  if (f.view === "upcoming") where.push(eq(consultation.status, "planned"));
  if (f.view === "past") where.push(sql`${consultation.status} <> 'planned'`);
  if (f.view === "unbilled") where.push(unbilledWhere!);
  if (f.consultantId) where.push(eq(consultation.consultantId, f.consultantId));
  if (f.clientId) where.push(eq(consultation.clientId, f.clientId));
  if (f.scopeOwner) where.push(or(eq(client.ownerId, f.scopeOwner), eq(consultation.consultantId, f.scopeOwner))!);
  return db.select({ c: consultation, clientName: client.name, consultantName: user.name, invoiceNumber: billingDoc.number, packageTitle: servicePackage.title })
    .from(consultation).innerJoin(client, eq(client.id, consultation.clientId))
    .leftJoin(user, eq(user.id, consultation.consultantId))
    .leftJoin(billingDoc, eq(billingDoc.id, consultation.billingDocId))
    .leftJoin(servicePackage, eq(servicePackage.id, consultation.packageId))
    .where(and(isNull(client.deletedAt), ...where))
    .orderBy(f.view === "upcoming" ? asc(consultation.startAt) : desc(consultation.startAt)).limit(limit);
}

export async function getConsultation(id: string, scopeOwner: string | null = null) {
  const [row] = await db.select({ c: consultation, clientName: client.name, consultantName: user.name, invoiceNumber: billingDoc.number, packageTitle: servicePackage.title })
    .from(consultation).innerJoin(client, eq(client.id, consultation.clientId))
    .leftJoin(user, eq(user.id, consultation.consultantId))
    .leftJoin(billingDoc, eq(billingDoc.id, consultation.billingDocId))
    .leftJoin(servicePackage, eq(servicePackage.id, consultation.packageId))
    .where(and(eq(consultation.id, id), isNull(client.deletedAt), scopeOwner ? or(eq(client.ownerId, scopeOwner), eq(consultation.consultantId, scopeOwner)) : undefined));
  return row ?? null;
}

export async function clientPackages(clientId: string) {
  const rows = await db.select().from(servicePackage).where(eq(servicePackage.clientId, clientId)).orderBy(desc(servicePackage.createdAt)).limit(20);
  const used = await packageUsage(rows.map((r) => r.id));
  return rows.map((p) => ({ ...p, used: used.get(p.id) ?? 0, remaining: p.minutesTotal - (used.get(p.id) ?? 0) }));
}

export async function consultationTypes(activeOnly = true) {
  return db.select().from(consultationType).where(activeOnly ? eq(consultationType.active, true) : undefined).orderBy(asc(consultationType.position), asc(consultationType.name));
}

/** Hours and money per consultant for the last months. */
export async function consultingReport(scopeOwner: string | null = null, months = 3) {
  const since = sql`date_trunc('month', now() at time zone 'Europe/Moscow') - make_interval(months => ${months - 1})`;
  const rows = await db.execute<{ name: string | null; sessions: number; minutes: number; packaged: number; invoiced: number; unbilled: string }>(sql`
    select u.name, count(*)::int sessions, coalesce(sum(c.duration_min), 0)::int minutes,
      count(*) filter (where c.package_id is not null)::int packaged,
      count(*) filter (where c.billing_doc_id is not null)::int invoiced,
      coalesce(sum(case when c.package_id is null then c.price
        else round(c.price * greatest(0, c.duration_min - coalesce(c.package_minutes, c.duration_min)) / c.duration_min, 2) end)
        filter (where c.billable and c.billing_doc_id is null), 0)::text unbilled
    from consultation c join client cl on cl.id = c.client_id left join "user" u on u.id = c.consultant_id
    where c.status = 'done' and (c.start_at at time zone 'Europe/Moscow') >= ${since}
      ${scopeOwner ? sql`and (cl.owner_id = ${scopeOwner} or c.consultant_id = ${scopeOwner})` : sql``}
    group by u.name order by minutes desc`);
  return [...rows].map((r) => ({ ...r, unbilled: Number(r.unbilled) }));
}

/** Daily: packages past their date become expired; finished-but-unmarked sessions are recalled to the consultant. */
export async function consultingDaily() {
  const expired = await db.update(servicePackage).set({ status: "expired" })
    .where(and(eq(servicePackage.status, "active"), lt(servicePackage.validUntil, todayMsk()))).returning({ id: servicePackage.id });
  const stale = await db.select({ consultantId: consultation.consultantId, n: sql<number>`count(*)::int` }).from(consultation)
    .innerJoin(client, eq(client.id, consultation.clientId))
    .where(and(isNull(client.deletedAt), eq(consultation.status, "planned"), lt(consultation.startAt, new Date(Date.now() - 3_600_000)))).groupBy(consultation.consultantId);
  const { notifyUsers } = await import("@/server/notify");
  for (const s of stale) {
    await notifyUsers([s.consultantId], "assigned", `📝 Не отмечены итоги консультаций: ${s.n}\nОтметьте, что проведены, — тогда они попадут в счёт или абонемент.`, "/consultations?view=upcoming");
  }
  return { expired: expired.length, reminded: stale.length };
}

/** What else the consultant has at that time (other planned sessions, calendar events): to warn, not to forbid. */
export async function consultantBusy(consultantId: string, startAt: Date, durationMin: number, exceptConsultationId?: string) {
  const endAt = new Date(startAt.getTime() + durationMin * 60_000);
  const rows = await db.select({ id: calendarEvent.id, title: calendarEvent.title, startAt: calendarEvent.startAt }).from(calendarEvent)
    .where(and(sql`${consultantId} = any(${calendarEvent.attendeeIds})`, eq(calendarEvent.allDay, false), lt(calendarEvent.startAt, endAt), gt(calendarEvent.endAt, startAt)));
  const own = exceptConsultationId
    ? (await db.select({ e: consultation.calendarEventId }).from(consultation).where(eq(consultation.id, exceptConsultationId)))[0]?.e ?? null
    : null;
  return rows.filter((r) => r.id !== own);
}
