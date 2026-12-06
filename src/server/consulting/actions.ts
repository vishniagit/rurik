"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, max, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { billingDoc, client, consultation, consultationType, deal, customField, servicePackage, user } from "@/db/schema";
import { requireRole, requireWriter } from "@/lib/auth/session";
import { vatFromValue } from "@/lib/billing/calc";
import { getSetting, setSetting } from "@/lib/settings/store";
import { formatMinutes } from "@/lib/consulting/labels";
import { moscowToUtc } from "@/lib/validation/crm";
import { audit, logActivity } from "@/server/activity";
import { addDays, issueBillingDoc, todayMsk } from "@/server/billing/service";
import { clientInScope, dealInScope, ownerScope } from "@/server/scope";
import { billConsultations, cancelConsultation, consultantBusy, createConsultation, finishConsultation, getConsultation, recalcPackage, updateConsultation } from "./service";

type R<T = undefined> = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; data?: T };
const DENY = { ok: false, error: "Нет доступа" } as const;

const num = (v: unknown) => (typeof v === "string" ? Number(v.replace(/\s/g, "").replace(",", ".")) : v);
const opt = (v: unknown) => (v === "" || v === "none" || v === undefined ? null : v);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Укажите дату");
const hhmm = z.string().regex(/^\d{2}:\d{2}$/, "Укажите время");

const revalidate = (clientId?: string | null) => {
  revalidatePath("/consultations", "layout");
  revalidatePath("/calendar");
  if (clientId) revalidatePath(`/clients/${clientId}`);
};

async function visible(me: { id: string; role: string }, id: string) {
  return z.uuid().safeParse(id).success ? getConsultation(id, await ownerScope(me)) : null;
}

const consultationSchema = z.object({
  clientId: z.uuid("Выберите клиента"), dealId: z.preprocess(opt, z.uuid().nullable()), typeId: z.preprocess(opt, z.uuid().nullable()),
  consultantId: z.string().min(1, "Выберите консультанта"), date: isoDate, time: hhmm,
  durationMin: z.preprocess(num, z.number().int().min(5, "От 5 минут").max(24 * 60)),
  format: z.enum(["online", "office", "phone", "visit"]), location: z.preprocess(opt, z.string().trim().max(500).nullable()),
  topic: z.string().trim().max(300), price: z.preprocess(num, z.number().min(0).max(1e10)),
});

export async function saveConsultation(id: string | null, form: FormData): Promise<R<{ id: string }>> {
  const me = await requireWriter();
  const p = consultationSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, fieldErrors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const d = p.data;
  const [c] = await db.select({ id: client.id }).from(client).where(and(eq(client.id, d.clientId), isNull(client.deletedAt)));
  if (!c || !(await clientInScope(me, d.clientId)) || !(await dealInScope(me, d.dealId))) return DENY;
  if (d.dealId) {
    const [own] = await db.select({ id: deal.id }).from(deal).where(and(eq(deal.id, d.dealId), eq(deal.clientId, d.clientId)));
    if (!own) return { ok: false, error: "Сделка относится к другому клиенту" };
  }
  const [u] = await db.select({ role: user.role, banned: user.banned }).from(user).where(eq(user.id, d.consultantId));
  if (!u || u.banned || u.role === "observer") return { ok: false, fieldErrors: { consultantId: "Этого сотрудника назначить нельзя" } };
  const startAt = moscowToUtc(d.date, d.time);
  const common = { dealId: d.dealId, typeId: d.typeId, consultantId: d.consultantId, startAt, durationMin: d.durationMin, format: d.format, location: d.location, topic: d.topic, price: d.price, billable: form.get("billable") === "on" };
  if (id) {
    const cur = await visible(me, id);
    if (!cur || cur.c.clientId !== d.clientId) return DENY;
    if (!(await updateConsultation(id, common))) return { ok: false, error: "Консультация уже в счёте — изменить нельзя" };
    revalidate(cur.c.clientId);
    return { ok: true, message: "Сохранено", data: { id } };
  }
  const row = await createConsultation({ clientId: d.clientId, ...common }, me.id);
  revalidate(d.clientId);
  const busy = await consultantBusy(row.consultantId ?? me.id, row.startAt, row.durationMin, row.id).catch(() => []);
  const clash = busy.length ? ` Внимание: у консультанта в это время уже есть «${busy[0].title}»${busy.length > 1 ? ` и ещё ${busy.length - 1}` : ""}.` : "";
  return { ok: true, message: `Консультация записана.${clash}`, data: { id: row.id } };
}

export async function finishConsultationAction(id: string, form: FormData): Promise<R> {
  const me = await requireWriter();
  const cur = await visible(me, id);
  if (!cur) return DENY;
  const p = z.object({
    status: z.enum(["done", "no_show"]), summary: z.string().max(20_000).default(""), nextSteps: z.string().max(2000).default(""),
    durationMin: z.preprocess(num, z.number().int().min(5).max(24 * 60)),
  }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, error: "Проверьте поля" };
  const r = await finishConsultation(id, { ...p.data, createTask: form.get("createTask") === "on", billable: p.data.status === "no_show" ? form.get("billable") === "on" : form.get("billable") !== null }, me.id);
  if (!r) return { ok: false, error: "Консультация отменена или уже в счёте" };
  revalidate(cur.c.clientId);
  const extra = [
    r.taskId ? "задача по следующему шагу создана" : "",
    r.balance ? `в абонементе осталось ${formatMinutes(Math.max(0, r.balance.remaining))}` : "",
    r.overflow ? `абонемента не хватило: ${formatMinutes(r.overflow)} — в счёт` : "",
    r.unpriced ? "цена не указана, в счёт не попадёт" : "",
  ].filter(Boolean).join(", ");
  return { ok: true, message: `${p.data.status === "done" ? "Итоги сохранены" : "Отмечена неявка"}${extra ? ` · ${extra}` : ""}` };
}

/** Text of the results only (what was discussed, next step): allowed after invoicing too — money fields stay locked. */
export async function saveConsultationNotes(id: string, form: FormData): Promise<R> {
  const me = await requireWriter();
  const cur = await visible(me, id);
  if (!cur) return DENY;
  if (cur.c.status !== "done") return { ok: false, error: "Итоги пишут у проведённой консультации" };
  const p = z.object({ summary: z.string().max(20_000).default(""), nextSteps: z.string().max(2000).default("") }).safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, error: "Проверьте поля" };
  await db.update(consultation).set({ summary: p.data.summary.trim() || null, nextSteps: p.data.nextSteps.trim() || null }).where(eq(consultation.id, id));
  await audit(me.id, "consultation.notes", "consultation", id, { billed: !!cur.c.billingDocId });
  revalidate(cur.c.clientId);
  return { ok: true, message: "Итоги обновлены" };
}

export async function cancelConsultationAction(id: string): Promise<R> {
  const me = await requireWriter();
  const cur = await visible(me, id);
  if (!cur) return DENY;
  if (!(await cancelConsultation(id, me.id))) return { ok: false, error: "Консультация уже в счёте" };
  revalidate(cur.c.clientId);
  return { ok: true, message: "Консультация отменена" };
}

export async function deleteConsultation(id: string): Promise<R> {
  const me = await requireRole("admin");
  const [row] = await db.select().from(consultation).where(eq(consultation.id, id));
  if (!row) return { ok: false, error: "Не найдена" };
  if (row.billingDocId) return { ok: false, error: "Консультация в счёте — сначала отмените счёт" };
  await cancelConsultation(id, me.id);
  await db.delete(consultation).where(eq(consultation.id, id));
  if (row.packageId) await recalcPackage(row.packageId);
  await audit(me.id, "consultation.delete", "consultation", id, { topic: row.topic });
  revalidate(row.clientId);
  return { ok: true, message: "Удалена" };
}

async function companyReady() {
  const c = (await getSetting("company")).value;
  return c.name && c.inn && c.account && c.bic ? null : "Сначала заполните реквизиты своей компании: Настройки → Реквизиты и документы";
}

export async function billClientConsultations(clientId: string): Promise<R<{ invoiceId: string }>> {
  const me = await requireWriter();
  if (!z.uuid().safeParse(clientId).success || !(await clientInScope(me, clientId))) return DENY;
  const missing = await companyReady();
  if (missing) return { ok: false, error: missing };
  const r = await billConsultations(clientId, me.id);
  if (!r) return { ok: false, error: "Нет проведённых консультаций без счёта" };
  revalidate(clientId);
  revalidatePath("/billing", "layout");
  return { ok: true, message: r.pdfError ? `Счёт выставлен (консультаций ${r.count}), но PDF не собрался — откройте счёт и пересоберите` : `Счёт выставлен: консультаций ${r.count}`, data: { invoiceId: r.invoiceId } };
}

const packageSchema = z.object({
  clientId: z.uuid(), title: z.string().trim().min(1, "Название").max(200),
  hours: z.preprocess(num, z.number().min(0.5, "От 0,5 часа").max(10_000)), price: z.preprocess(num, z.number().min(0).max(1e10)),
  validUntil: z.preprocess(opt, isoDate.nullable()),
});

export async function savePackage(form: FormData): Promise<R> {
  const me = await requireWriter();
  const p = packageSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, fieldErrors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const d = p.data;
  if (!(await clientInScope(me, d.clientId))) return DENY;
  const invoice = form.get("invoice") === "on" && d.price > 0;
  if (invoice) {
    const missing = await companyReady();
    if (missing) return { ok: false, error: missing };
  }
  const [row] = await db.insert(servicePackage).values({
    clientId: d.clientId, title: d.title, minutesTotal: Math.round(d.hours * 60), price: d.price.toFixed(2), startedOn: todayMsk(), validUntil: d.validUntil, createdBy: me.id,
  }).returning({ id: servicePackage.id });
  await logActivity({ clientId: d.clientId, type: "consultation", summary: `Абонемент «${d.title}»: ${d.hours} ч`, actorId: me.id });
  let message = "Абонемент добавлен";
  if (invoice) {
    let failed = "";
    const billing = (await getSetting("billing")).value;
    let docId: string | null = null;
    try {
      docId = await issueBillingDoc({
        kind: "invoice", clientId: d.clientId, date: todayMsk(), dueDate: addDays(todayMsk(), billing.dueDays), userId: me.id,
        lines: [{ name: `${d.title} (консультационные услуги, ${d.hours} ч)`, unit: "усл.", qty: 1, price: d.price, discountPct: 0, vatRate: (await getSetting("company")).value.vatMode === "vat" ? ((await getSetting("company")).value.vatRate as 22) : null }],
      });
    } catch (e) {
      docId = (e as { docId?: string }).docId ?? null;
      failed = (e as Error).message;
    }
    if (docId) {
      await db.update(servicePackage).set({ billingDocId: docId }).where(eq(servicePackage.id, row.id));
      message = "Абонемент добавлен, счёт выставлен";
    } else message = `Абонемент добавлен, но счёт не выставлен: ${failed.slice(0, 200)}`;
  }
  revalidate(d.clientId);
  revalidatePath("/billing", "layout");
  return { ok: true, message };
}

export async function cancelPackage(id: string): Promise<R> {
  const me = await requireWriter();
  const [p] = await db.select().from(servicePackage).where(eq(servicePackage.id, id));
  if (!p || !(await clientInScope(me, p.clientId))) return DENY;
  await db.update(servicePackage).set({ status: "cancelled" }).where(eq(servicePackage.id, id));
  await logActivity({ clientId: p.clientId, type: "consultation", summary: `Абонемент «${p.title}» отменён`, actorId: me.id });
  revalidate(p.clientId);
  const [bill] = p.billingDocId ? await db.select({ number: billingDoc.number }).from(billingDoc)
    .where(and(eq(billingDoc.id, p.billingDocId), isNull(billingDoc.deletedAt), ne(billingDoc.status, "cancelled"))) : [];
  return { ok: true, message: `Абонемент отменён${bill ? `. Счёт № ${bill.number} за него остаётся — если он не нужен, отмените его в «Финансах»` : ""}` };
}

// ---------------- CRM settings ----------------
const typeSchema = z.object({
  name: z.string().trim().min(1, "Название").max(120), durationMin: z.preprocess(num, z.number().int().min(5).max(24 * 60)),
  price: z.preprocess(num, z.number().min(0).max(1e10)), vatRate: z.enum(["none", "0", "5", "7", "10", "22"]),
});

export async function saveConsultationType(id: string | null, form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const p = typeSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, fieldErrors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const v = { ...p.data, price: p.data.price.toFixed(2), vatRate: vatFromValue(p.data.vatRate), active: form.get("active") === "on" };
  if (id) await db.update(consultationType).set(v).where(eq(consultationType.id, id));
  else {
    const [{ m }] = await db.select({ m: max(consultationType.position) }).from(consultationType);
    await db.insert(consultationType).values({ ...v, position: (m ?? 0) + 1, createdBy: me.id });
  }
  revalidatePath("/settings/crm");
  return { ok: true, message: "Тип консультации сохранён" };
}

export async function deleteConsultationType(id: string): Promise<R> {
  const me = await requireRole("admin");
  await db.delete(consultationType).where(eq(consultationType.id, id));
  await audit(me.id, "consultation_type.delete", "consultation_type", id);
  revalidatePath("/settings/crm");
  return { ok: true, message: "Удалено" };
}

const crmSchema = z.object({
  noShowBillable: z.boolean(), askLossReason: z.boolean(), servicesOnly: z.boolean(),
  lowPackageHours: z.number().min(0).max(1000), defaultFormat: z.enum(["online", "office", "phone", "visit"]),
});

export async function saveCrmSettings(input: unknown): Promise<R> {
  const me = await requireRole("admin");
  const p = crmSchema.safeParse(input);
  if (!p.success) return { ok: false, error: "Проверьте значения" };
  const { lowPackageHours, ...rest } = p.data;
  await setSetting("crm", { ...rest, lowPackageMinutes: Math.round(lowPackageHours * 60) }, {}, me.id);
  await audit(me.id, "settings.crm", "app_setting", "crm", p.data);
  revalidatePath("/", "layout");
  return { ok: true, message: "Настройки CRM сохранены" };
}

const fieldSchema = z.object({
  entity: z.enum(["client", "deal"]), label: z.string().trim().min(1, "Название поля").max(80),
  type: z.enum(["text", "number", "date", "select", "checkbox"]), options: z.string().max(2000).default(""),
});

export async function saveCustomField(id: string | null, form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const p = fieldSchema.safeParse(Object.fromEntries(form));
  if (!p.success) return { ok: false, fieldErrors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const options = [...new Set(p.data.options.split(/[\n,;]/).map((s) => s.trim()).filter(Boolean))].slice(0, 50);
  if (p.data.type === "select" && options.length < 2) return { ok: false, fieldErrors: { options: "Перечислите хотя бы два варианта" } };
  const v = { label: p.data.label, options, required: form.get("required") === "on", active: form.get("active") === "on" };
  // The type and the entity never change once values exist.
  if (id) await db.update(customField).set(v).where(eq(customField.id, id));
  else {
    const [{ m }] = await db.select({ m: max(customField.position) }).from(customField);
    await db.insert(customField).values({ ...v, entity: p.data.entity, type: p.data.type, position: (m ?? 0) + 1, createdBy: me.id });
  }
  revalidatePath("/settings/crm");
  return { ok: true, message: "Поле сохранено" };
}

export async function deleteCustomField(id: string): Promise<R> {
  const me = await requireRole("admin");
  const [f] = await db.delete(customField).where(eq(customField.id, id)).returning({ label: customField.label });
  await audit(me.id, "custom_field.delete", "custom_field", id, { label: f?.label });
  revalidatePath("/settings/crm");
  return { ok: true, message: "Поле удалено" };
}
