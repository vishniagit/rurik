"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { billingDoc, client, deal, dealItem, payment, product } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { vatFromValue, type LineInput } from "@/lib/billing/calc";
import { BankFormatError } from "@/lib/billing/bank1c";
import { getSetting, setSetting } from "@/lib/settings/store";
import { audit, logActivity } from "@/server/activity";
import {
  addDays, addPaymentInternal, dealLines, docTitle, importStatement, issueBillingDoc, recalcInvoice, renderBillingDoc, syncDealAmount, todayMsk,
} from "./service";
import { saveBranding, saveCustomTemplate, TemplateError, validateTemplate } from "./render";
import { releaseFromInvoice } from "@/server/consulting/service";
import { billingInScope, clientInScope, dealInScope } from "@/server/scope";

type R<T = undefined> = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string>; data?: T };

const revalidateBilling = (clientId?: string | null, dealId?: string | null) => {
  revalidatePath("/billing", "layout");
  if (clientId) revalidatePath(`/clients/${clientId}`);
  if (dealId) revalidatePath(`/deals/${dealId}`);
};

const money = z.preprocess((v) => (typeof v === "string" ? Number(v.replace(/\s/g, "").replace(",", ".")) : v), z.number().min(0).max(1e12));
const vat = z.preprocess((v) => (v === null || v === undefined ? "none" : String(v)), z.enum(["none", "0", "5", "7", "10", "22"]));
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Дата в формате ГГГГ-ММ-ДД");

// ---------------- Catalog ----------------
const productSchema = z.object({
  name: z.string().trim().min(1, "Укажите название").max(300), sku: z.string().trim().max(60).optional().transform((v) => v || null),
  kind: z.enum(["goods", "service"]), unit: z.string().trim().min(1).max(20), price: money, vatRate: vat,
  description: z.string().trim().max(2000).optional().transform((v) => v || null),
});

export async function saveProduct(id: string | null, form: FormData): Promise<R<{ id: string }>> {
  const me = await requireWriter();
  const parsed = productSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const v = { ...parsed.data, price: parsed.data.price.toFixed(2), vatRate: vatFromValue(parsed.data.vatRate) };
  let pid = id;
  if (id) await db.update(product).set(v).where(eq(product.id, id));
  else pid = (await db.insert(product).values({ ...v, createdBy: me.id }).returning({ id: product.id }))[0].id;
  revalidatePath("/billing/products");
  return { ok: true, message: id ? "Сохранено" : "Добавлено в каталог", data: { id: pid! } };
}

export async function archiveProduct(id: string, active: boolean): Promise<R> {
  await requireWriter();
  await db.update(product).set({ isActive: active }).where(eq(product.id, id));
  revalidatePath("/billing/products");
  return { ok: true, message: active ? "Возвращено в каталог" : "Убрано в архив" };
}

export async function deleteProduct(id: string): Promise<R> {
  const me = await requireRole("admin");
  await db.update(product).set({ deletedAt: new Date() }).where(eq(product.id, id));
  await audit(me.id, "product.delete", "product", id);
  revalidatePath("/billing/products");
  return { ok: true, message: "Удалено" };
}

// ---------------- Deal line items ----------------
const lineSchema = z.object({
  productId: z.string().uuid().nullable().optional(), name: z.string().trim().min(1, "Наименование").max(500), unit: z.string().trim().min(1).max(20),
  qty: z.number().positive().max(1e9), price: z.number().min(0).max(1e12), discountPct: z.number().min(0).max(100).default(0), vatRate: vat,
});

export async function saveDealItems(dealId: string, lines: unknown): Promise<R> {
  const me = await requireWriter();
  if (!(await dealInScope(me, dealId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const parsed = z.array(lineSchema).max(200).safeParse(lines);
  if (!parsed.success) return { ok: false, error: `Проверьте позиции: ${parsed.error.issues[0]?.message ?? ""}` };
  const [d] = await db.select({ id: deal.id, clientId: deal.clientId }).from(deal).where(and(eq(deal.id, dealId), isNull(deal.deletedAt)));
  if (!d) return { ok: false, error: "Сделка не найдена" };
  await db.transaction(async (tx) => {
    await tx.delete(dealItem).where(eq(dealItem.dealId, dealId));
    if (parsed.data.length) {
      await tx.insert(dealItem).values(parsed.data.map((l, i) => ({
        dealId, productId: l.productId ?? null, name: l.name, unit: l.unit, qty: String(l.qty), price: l.price.toFixed(2),
        discountPct: String(l.discountPct), vatRate: vatFromValue(l.vatRate), position: i,
      })));
      await syncDealAmount(dealId, tx);
    }
  });
  await logActivity({ clientId: d.clientId, dealId, type: "deal_items", summary: `Позиции сделки обновлены (${parsed.data.length})`, actorId: me.id });
  revalidateBilling(d.clientId, dealId);
  revalidatePath("/deals");
  return { ok: true, message: "Позиции сохранены" };
}

// ---------------- Billing documents ----------------
const issueSchema = z.object({
  kind: z.enum(["quote", "invoice", "act", "contract"]), clientId: z.string().uuid(), dealId: z.string().uuid().nullable().optional(),
  date: isoDate, dueDate: isoDate.nullable().optional(), note: z.string().trim().max(2000).nullable().optional(),
  basedOnId: z.string().uuid().nullable().optional(), lines: z.array(lineSchema).max(200).optional(),
});

export async function createBillingDoc(input: unknown): Promise<R<{ id: string; documentId: string | null }>> {
  const me = await requireWriter();
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте поля" };
  const v = parsed.data;
  if (!(await clientInScope(me, v.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [c] = await db.select({ id: client.id }).from(client).where(and(eq(client.id, v.clientId), isNull(client.deletedAt)));
  if (!c) return { ok: false, error: "Клиент не найден" };
  if (v.dealId) {
    const [dl] = await db.select({ clientId: deal.clientId }).from(deal).where(eq(deal.id, v.dealId));
    if (dl?.clientId !== v.clientId) return { ok: false, error: "Сделка относится к другому клиенту" };
  }
  if (v.basedOnId) {
    const [b] = await db.select({ clientId: billingDoc.clientId }).from(billingDoc).where(eq(billingDoc.id, v.basedOnId));
    if (b?.clientId !== v.clientId) return { ok: false, error: "Документ-основание относится к другому клиенту" };
  }
  const company = (await getSetting("company")).value;
  if (!company.name || !company.inn) return { ok: false, error: "Сначала заполните реквизиты своей компании: Настройки → Реквизиты и документы" };
  if (v.kind === "invoice" && (!company.account || !company.bic)) return { ok: false, error: "Для счёта нужны банковские реквизиты: Настройки → Реквизиты и документы" };
  let lines: LineInput[] | undefined = v.lines?.map((l) => ({ name: l.name, unit: l.unit, qty: l.qty, price: l.price, discountPct: l.discountPct, vatRate: vatFromValue(l.vatRate) }));
  if (!lines?.length && v.basedOnId) {
    const [base] = await db.select({ lines: billingDoc.lines }).from(billingDoc).where(eq(billingDoc.id, v.basedOnId));
    lines = base?.lines;
  }
  if (!lines?.length && v.dealId) lines = await dealLines(v.dealId);
  if (!lines?.length) return { ok: false, error: "Добавьте хотя бы одну позицию (товар или услугу)" };
  const billing = (await getSetting("billing")).value;
  const dueDate = v.dueDate ?? (v.kind === "invoice" ? addDays(v.date, billing.dueDays) : v.kind === "quote" ? addDays(v.date, billing.quoteValidDays) : null);
  try {
    const id = await issueBillingDoc({ kind: v.kind, clientId: v.clientId, dealId: v.dealId ?? null, date: v.date, dueDate, lines, note: v.note ?? null, basedOnId: v.basedOnId ?? null, userId: me.id });
    const [row] = await db.select({ documentId: billingDoc.documentId }).from(billingDoc).where(eq(billingDoc.id, id));
    revalidateBilling(v.clientId, v.dealId);
    return { ok: true, message: "Документ готов", data: { id, documentId: row?.documentId ?? null } };
  } catch (e) {
    const docId = (e as { docId?: string }).docId;
    revalidateBilling(v.clientId, v.dealId);
    return docId ? { ok: false, error: (e as Error).message, data: { id: docId, documentId: null } } : { ok: false, error: (e as Error).message };
  }
}

export async function regenerateBillingDoc(id: string): Promise<R> {
  const me = await requireWriter();
  if (!(await billingInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  // A draft takes today's requisites; an issued document keeps those it was issued with (only the template changes).
  const [cur] = await db.select({ status: billingDoc.status }).from(billingDoc).where(eq(billingDoc.id, id));
  const draft = cur?.status === "draft";
  try {
    await renderBillingDoc(id, me.id, draft);
  } catch (e) {
    return { ok: false, error: e instanceof TemplateError ? e.message : `Не удалось собрать PDF: ${(e as Error).message}` };
  }
  revalidateBilling();
  return { ok: true, message: draft ? "PDF пересобран по текущим реквизитам и шаблону" : "PDF пересобран по шаблону; реквизиты — на дату выпуска документа" };
}

export async function setBillingStatus(id: string, rawStatus: "sent" | "signed" | "cancelled" | "draft"): Promise<R> {
  const me = await requireWriter();
  if (!(await billingInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const status = z.enum(["sent", "signed", "cancelled", "draft"]).parse(rawStatus);
  const [d] = await db.select().from(billingDoc).where(eq(billingDoc.id, id));
  if (!d) return { ok: false, error: "Не найден" };
  if (status === "signed" && d.kind !== "act" && d.kind !== "contract") return { ok: false, error: "Подписать можно акт или договор" };
  await db.update(billingDoc).set({ status, sentAt: status === "sent" ? d.sentAt ?? new Date() : d.sentAt }).where(eq(billingDoc.id, id));
  if (d.kind === "invoice" && status !== "cancelled") await recalcInvoice(id);
  const warning = status === "cancelled" ? await releaseFromInvoice(id) : null;
  await logActivity({ clientId: d.clientId, dealId: d.dealId, type: "billing_status", summary: `${docTitle(d.kind, d.number, d.date)}: ${{ sent: "отправлен", signed: "подписан", cancelled: "отменён", draft: "черновик" }[status]}`, refType: "billing_doc", refId: id, actorId: me.id });
  revalidateBilling(d.clientId, d.dealId);
  return { ok: true, message: warning ? `Статус обновлён. ${warning}` : "Статус обновлён" };
}

export async function deleteBillingDoc(id: string): Promise<R> {
  const me = await requireRole("admin");
  const [d] = await db.update(billingDoc).set({ deletedAt: new Date() }).where(eq(billingDoc.id, id)).returning();
  const warning = await releaseFromInvoice(id);
  if (d) await audit(me.id, "billing.delete", "billing_doc", id, { number: d.number, kind: d.kind });
  revalidateBilling(d?.clientId, d?.dealId);
  return { ok: true, message: warning ? `Документ удалён. ${warning}` : "Документ удалён" };
}

// ---------------- Payments ----------------
const paymentSchema = z.object({ invoiceId: z.string().uuid(), amount: money.refine((n) => n > 0, "Сумма больше нуля"), date: isoDate, purpose: z.string().trim().max(500).optional() });

export async function addPayment(input: unknown): Promise<R> {
  const me = await requireWriter();
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте поля" };
  const [inv] = await db.select().from(billingDoc).where(and(eq(billingDoc.id, parsed.data.invoiceId), eq(billingDoc.kind, "invoice")));
  if (!inv) return { ok: false, error: "Счёт не найден" };
  if (!(await clientInScope(me, inv.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await addPaymentInternal({ invoiceId: inv.id, clientId: inv.clientId, amount: parsed.data.amount, date: parsed.data.date, purpose: parsed.data.purpose ?? null, userId: me.id });
  revalidateBilling(inv.clientId, inv.dealId);
  return { ok: true, message: "Оплата записана" };
}

export async function linkPayment(paymentId: string, invoiceId: string | null): Promise<R> {
  const me = await requireWriter();
  const [p] = await db.select().from(payment).where(eq(payment.id, paymentId));
  if (!p) return { ok: false, error: "Платёж не найден" };
  const [inv] = invoiceId ? await db.select().from(billingDoc).where(and(eq(billingDoc.id, invoiceId), eq(billingDoc.kind, "invoice"))) : [];
  if (invoiceId && !inv) return { ok: false, error: "Счёт не найден" };
  if (inv && !(await clientInScope(me, inv.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  // The payment's own side counts too: someone else's payment cannot be moved onto your invoice.
  if (p.clientId && !(await clientInScope(me, p.clientId))) return { ok: false, error: "Нет доступа к этому платежу" };
  // Changing a link that already exists (or removing it) shifts debts between invoices: admins only.
  if ((p.invoiceId || !invoiceId) && me.role !== "admin") return { ok: false, error: "Перепривязать или отвязать платёж может только администратор" };
  const moved = await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(payment).where(eq(payment.id, paymentId)).for("update");
    if (!cur || cur.invoiceId !== p.invoiceId) return false; // changed meanwhile by someone else
    await tx.update(payment).set({ invoiceId, clientId: inv?.clientId ?? cur.clientId }).where(eq(payment.id, paymentId));
    if (cur.invoiceId) await recalcInvoice(cur.invoiceId, tx);
    if (invoiceId) await recalcInvoice(invoiceId, tx);
    return true;
  });
  if (!moved) return { ok: false, error: "Платёж только что изменили — обновите страницу" };
  await audit(me.id, "payment.link", "payment", paymentId, { invoiceId });
  revalidateBilling(inv?.clientId);
  return { ok: true, message: invoiceId ? "Платёж привязан к счёту" : "Платёж отвязан" };
}

export async function deletePayment(id: string): Promise<R> {
  const me = await requireRole("admin");
  const [p] = await db.delete(payment).where(eq(payment.id, id)).returning();
  if (p?.invoiceId) await recalcInvoice(p.invoiceId);
  await audit(me.id, "payment.delete", "payment", id, { amount: p?.amount });
  revalidateBilling(p?.clientId);
  return { ok: true, message: "Платёж удалён" };
}

export async function importBankStatement(form: FormData): Promise<R<{ total: number; added: number; matched: number; skipped: number }>> {
  const me = await requireRole("admin");
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Выберите файл выписки (.txt)" };
  if (file.size > 20 * 1024 * 1024) return { ok: false, error: "Файл больше 20 МБ" };
  try {
    const r = await importStatement(new Uint8Array(await file.arrayBuffer()), file.name, me.id);
    await audit(me.id, "bank.import", "bank_import", r.importId, r);
    revalidateBilling();
    return { ok: true, message: `Поступлений: ${r.total}, новых: ${r.added}, привязано к счетам: ${r.matched}`, data: r };
  } catch (e) {
    return { ok: false, error: e instanceof BankFormatError ? e.message : `Не удалось прочитать выписку: ${(e as Error).message}` };
  }
}

// ---------------- Company & templates ----------------
const companySchema = z.object({
  name: z.string().trim().max(200), legalName: z.string().trim().max(300), inn: z.string().trim().regex(/^(\d{10}|\d{12})?$/, "ИНН — 10 или 12 цифр"),
  kpp: z.string().trim().regex(/^(\d{9})?$/, "КПП — 9 цифр"), ogrn: z.string().trim().regex(/^(\d{13}|\d{15})?$/, "ОГРН — 13 или 15 цифр"),
  address: z.string().trim().max(500), bankName: z.string().trim().max(300), bic: z.string().trim().regex(/^(\d{9})?$/, "БИК — 9 цифр"),
  corrAccount: z.string().trim().regex(/^(\d{20})?$/, "Корр. счёт — 20 цифр"), account: z.string().trim().regex(/^(\d{20})?$/, "Расчётный счёт — 20 цифр"),
  director: z.string().trim().max(200), directorPost: z.string().trim().max(100), accountant: z.string().trim().max(200),
  phone: z.string().trim().max(100), email: z.string().trim().max(200), website: z.string().trim().max(200),
  vatMode: z.enum(["none", "vat"]), vatRate: z.coerce.number().refine((n) => [0, 5, 7, 10, 22].includes(n)),
});

export async function saveCompany(_: unknown, form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const parsed = companySchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  await setSetting("company", parsed.data, {}, me.id);
  await audit(me.id, "settings.company", "app_setting", "company");
  revalidatePath("/settings/company");
  return { ok: true, message: "Реквизиты сохранены" };
}

const billingSchema = z.object({
  quote: z.string().trim().max(10), invoice: z.string().trim().max(10), act: z.string().trim().max(10), contract: z.string().trim().max(10),
  dueDays: z.coerce.number().int().min(0).max(365), quoteValidDays: z.coerce.number().int().min(1).max(365),
  overdueRemindDays: z.coerce.number().int().min(1).max(30), invoiceNote: z.string().trim().max(1000),
});

export async function saveBillingSettings(_: unknown, form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const parsed = billingSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])) };
  const { quote, invoice, act, contract, ...rest } = parsed.data;
  await setSetting("billing", { ...rest, prefixes: { quote, invoice, act, contract } }, {}, me.id);
  await audit(me.id, "settings.billing", "app_setting", "billing");
  revalidatePath("/settings/company");
  return { ok: true, message: "Настройки документов сохранены" };
}

const IMAGE_TYPES = /^image\/(png|jpeg|webp)$/;
const brandingName = z.enum(["logo", "stamp", "sign"]);
const templateKind = z.enum(["quote", "invoice", "act", "contract"]);

export async function uploadBranding(rawName: "logo" | "stamp" | "sign", form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const name = brandingName.parse(rawName);
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Выберите картинку" };
  if (!IMAGE_TYPES.test(file.type) || file.size > 5 * 1024 * 1024) return { ok: false, error: "PNG, JPEG или WebP до 5 МБ" };
  try {
    await saveBranding(name, Buffer.from(await file.arrayBuffer()));
  } catch {
    return { ok: false, error: "Не удалось прочитать картинку" };
  }
  const key = { logo: "hasLogo", stamp: "hasStamp", sign: "hasSign" }[name];
  await setSetting("company", { [key]: true }, {}, me.id);
  revalidatePath("/settings/company");
  return { ok: true, message: "Загружено" };
}

export async function removeBranding(rawName: "logo" | "stamp" | "sign"): Promise<R> {
  const me = await requireRole("admin");
  const name = brandingName.parse(rawName);
  await saveBranding(name, null);
  const key = { logo: "hasLogo", stamp: "hasStamp", sign: "hasSign" }[name];
  await setSetting("company", { [key]: false }, {}, me.id);
  revalidatePath("/settings/company");
  return { ok: true, message: "Удалено" };
}

export async function uploadTemplate(rawKind: "quote" | "invoice" | "act" | "contract", form: FormData): Promise<R> {
  const me = await requireRole("admin");
  const kind = templateKind.parse(rawKind);
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return { ok: false, error: "Выберите файл .docx" };
  if (!/\.docx$/i.test(file.name) || file.size > 10 * 1024 * 1024) return { ok: false, error: "Нужен файл Word (.docx) до 10 МБ" };
  const buf = Buffer.from(await file.arrayBuffer());
  const problem = validateTemplate(buf);
  if (problem) return { ok: false, error: `Шаблон не принят: ${problem}` };
  await saveCustomTemplate(kind, buf);
  const billing = (await getSetting("billing")).value;
  await setSetting("billing", { customTemplates: { ...billing.customTemplates, [kind]: file.name } }, {}, me.id);
  await audit(me.id, "billing.template", "app_setting", kind, { file: file.name });
  revalidatePath("/settings/company");
  return { ok: true, message: "Шаблон загружен" };
}

export async function resetTemplate(rawKind: "quote" | "invoice" | "act" | "contract"): Promise<R> {
  const me = await requireRole("admin");
  const kind = templateKind.parse(rawKind);
  await saveCustomTemplate(kind, null);
  const billing = (await getSetting("billing")).value;
  const next = { ...billing.customTemplates };
  delete next[kind];
  await setSetting("billing", { customTemplates: next }, {}, me.id);
  revalidatePath("/settings/company");
  return { ok: true, message: "Вернули встроенный шаблон" };
}

export async function todayForForms() {
  await requireUser();
  return todayMsk();
}
