import "server-only";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { and, asc, desc, eq, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { bankImport, billingDoc, client, contact, deal, dealItem, payment, type BillingKind, type BillingLine, type BillingRequisites } from "@/db/schema";
import { calcTotals, formatQty, formatRub, amountInWords, vatLine, paymentQrString, KIND_SHORT, type LineInput, type VatRate } from "@/lib/billing/calc";
import { decodeStatement, incoming, invoiceNumbersIn, parseStatement } from "@/lib/billing/bank1c";
import { pickInvoice } from "@/lib/billing/match";
import { getSetting } from "@/lib/settings/store";
import { logActivity } from "@/server/activity";
import { storeDocument } from "@/server/documents/service";
import { brandingImages, docxToPdf, qrPng, renderDocx, templateFor } from "./render";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export const todayMsk = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());
export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const dateText = (iso: string) => new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const dateShort = (iso: string) => iso.split("-").reverse().join(".");

async function nextSeq(tx: Tx, kind: BillingKind, year: number) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`billing:${kind}:${year}`}))`);
  const [{ m }] = await tx.select({ m: sql<number | null>`max(${billingDoc.seq})` }).from(billingDoc).where(and(eq(billingDoc.kind, kind), eq(billingDoc.year, year)));
  return (m ?? 0) + 1;
}

export async function dealLines(dealId: string): Promise<LineInput[]> {
  const rows = await db.select().from(dealItem).where(eq(dealItem.dealId, dealId)).orderBy(asc(dealItem.position));
  return rows.map((r) => ({ name: r.name, unit: r.unit, qty: Number(r.qty), price: Number(r.price), discountPct: Number(r.discountPct), vatRate: r.vatRate as VatRate }));
}

/** Keep the deal sum equal to its line items (when there are any). */
export async function syncDealAmount(dealId: string, tx: Tx | typeof db = db) {
  const rows = await tx.select().from(dealItem).where(eq(dealItem.dealId, dealId));
  if (!rows.length) return;
  const { total } = calcTotals(rows.map((r) => ({ name: r.name, unit: r.unit, qty: Number(r.qty), price: Number(r.price), discountPct: Number(r.discountPct), vatRate: r.vatRate as VatRate })));
  await tx.update(deal).set({ amount: total.toFixed(2) }).where(eq(deal.id, dealId));
}

const COMPANY_KEYS = ["name", "legalName", "inn", "kpp", "ogrn", "address", "bankName", "bic", "corrAccount", "account", "director", "directorPost", "accountant", "phone", "email", "website"] as const;
const CLIENT_KEYS = ["name", "legalName", "inn", "kpp", "ogrn", "address", "director", "directorPost", "phone", "email"] as const;
const pick = <K extends string>(src: Record<string, unknown> | undefined | null, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, typeof src?.[k] === "string" ? (src[k] as string) : ""])) as Record<K, string>;

/** Requisites of a document: the snapshot taken at its first render, or now (and kept) if it has none yet / `refresh`. */
async function requisitesFor(doc: typeof billingDoc.$inferSelect, refresh = false): Promise<BillingRequisites> {
  if (doc.requisites && !refresh) return doc.requisites;
  const company = (await getSetting("company")).value as unknown as Record<string, unknown>;
  const [c] = await db.select().from(client).where(eq(client.id, doc.clientId));
  const [primary] = await db.select().from(contact).where(eq(contact.clientId, doc.clientId)).orderBy(desc(contact.isPrimary), asc(contact.createdAt)).limit(1);
  const snap: BillingRequisites = {
    at: new Date().toISOString(), company: pick(company, COMPANY_KEYS), client: pick(c as unknown as Record<string, unknown>, CLIENT_KEYS), contactName: primary?.name ?? "",
  };
  await db.update(billingDoc).set({ requisites: snap }).where(eq(billingDoc.id, doc.id));
  return snap;
}

async function templateData(doc: typeof billingDoc.$inferSelect, refresh = false) {
  const billing = await getSetting("billing");
  const req = await requisitesFor(doc, refresh);
  const co = req.company;
  const c = req.client;
  const primary = { name: req.contactName };
  const [d] = doc.dealId ? await db.select({ title: deal.title }).from(deal).where(eq(deal.id, doc.dealId)) : [];
  const [base] = doc.basedOnId ? await db.select({ kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date }).from(billingDoc).where(eq(billingDoc.id, doc.basedOnId)) : [];
  const lines = doc.lines;
  const totals = calcTotals(lines);
  return {
    номер: doc.number, дата: dateShort(doc.date), дата_текстом: dateText(doc.date),
    срок_оплаты: doc.kind === "invoice" || doc.kind === "contract" ? (doc.dueDate ? dateShort(doc.dueDate) : "") : "",
    действует_до: doc.kind === "quote" && doc.dueDate ? dateShort(doc.dueDate) : "",
    "поставщик.название": co.name, "поставщик.полное_название": co.legalName || co.name, "поставщик.инн": co.inn, "поставщик.кпп": co.kpp, "поставщик.огрн": co.ogrn,
    "поставщик.адрес": co.address, "поставщик.банк": co.bankName, "поставщик.бик": co.bic, "поставщик.корсчет": co.corrAccount, "поставщик.счет": co.account,
    "поставщик.директор": co.director, "поставщик.должность_директора": co.directorPost, "поставщик.бухгалтер": co.accountant || co.director,
    "поставщик.телефон": co.phone, "поставщик.email": co.email, "поставщик.сайт": co.website,
    "клиент.название": c?.name ?? "", "клиент.полное_название": c?.legalName || c?.name || "", "клиент.инн": c?.inn ?? "", "клиент.кпп": c?.kpp ?? "",
    "клиент.огрн": c?.ogrn ?? "", "клиент.адрес": c?.address ?? "", "клиент.директор": c?.director ?? "", "клиент.должность_директора": c?.directorPost ?? "",
    "клиент.телефон": c?.phone ?? "", "клиент.email": c?.email ?? "", "контакт.имя": primary?.name ?? "",
    сделка: d?.title ?? "",
    основание: base ? `${KIND_SHORT[base.kind]} № ${base.number} от ${dateShort(base.date)}` : "",
    позиции: totals.lines.map((l, i) => ({
      "№": i + 1, наименование: l.name, кол_во: formatQty(l.qty), ед: l.unit, цена: formatRub(l.price * (1 - l.discountPct / 100)), сумма: formatRub(l.amount),
      ндс: l.vatRate == null ? "без НДС" : `${l.vatRate}%`,
    })),
    итого: formatRub(totals.total), ндс_строка: vatLine(totals.rates, totals.vat), ндс: formatRub(totals.vat), всего: formatRub(totals.total),
    сумма_прописью: amountInWords(totals.total), количество_позиций: totals.count,
    примечание: doc.note ?? (doc.kind === "invoice" ? billing.value.invoiceNote : ""),
    _qr: doc.kind === "invoice"
      ? paymentQrString({ name: co.legalName || co.name, account: co.account, bankName: co.bankName, bic: co.bic, corrAccount: co.corrAccount, inn: co.inn, kpp: co.kpp },
          totals.total, `Оплата по счёту № ${doc.number} от ${dateShort(doc.date)}. ${totals.vat ? vatLine(totals.rates, totals.vat) : "Без НДС"}`)
      : null,
  };
}

export function docTitle(kind: BillingKind, number: string, date: string) {
  return `${KIND_SHORT[kind]} № ${number} от ${dateShort(date)}`;
}

/** Render the document (custom or built-in template) to PDF and store it in «Документы» (new version on re-render). */
/** `refreshRequisites`: take today's requisites instead of the snapshot (only for drafts — see regenerateBillingDoc). */
export async function renderBillingDoc(id: string, userId: string | null, refreshRequisites = false) {
  const [doc] = await db.select().from(billingDoc).where(eq(billingDoc.id, id));
  if (!doc) throw new Error("Документ не найден");
  const billing = (await getSetting("billing")).value;
  const data = await templateData(doc, refreshRequisites);
  const images = await brandingImages();
  images.qr = data._qr ? await qrPng(data._qr) : null;
  const docx = await renderDocx(await templateFor(doc.kind, !!billing.customTemplates[doc.kind]), data, images);
  const pdf = await docxToPdf(docx);
  const title = docTitle(doc.kind, doc.number, doc.date);
  const documentId = await storeDocument({
    exemptQuota: true,
    stream: Readable.from(pdf), filename: `${title.replace(/[№/\\]/g, "").replace(/\s+/g, " ")}.pdf`, mime: "application/pdf", userId,
    documentId: doc.documentId, clientId: doc.clientId, dealId: doc.dealId, title,
  });
  if (!doc.documentId) await db.update(billingDoc).set({ documentId }).where(eq(billingDoc.id, id));
  return { documentId, docx };
}

export async function renderDocxOnly(id: string) {
  const [doc] = await db.select().from(billingDoc).where(eq(billingDoc.id, id));
  if (!doc) throw new Error("Документ не найден");
  const billing = (await getSetting("billing")).value;
  const data = await templateData(doc);
  const images = await brandingImages();
  images.qr = data._qr ? await qrPng(data._qr) : null;
  return { docx: await renderDocx(await templateFor(doc.kind, !!billing.customTemplates[doc.kind]), data, images), title: docTitle(doc.kind, doc.number, doc.date) };
}

export type IssueInput = {
  kind: BillingKind; clientId: string; dealId?: string | null; date: string; dueDate?: string | null; lines: LineInput[]; note?: string | null;
  basedOnId?: string | null; userId: string;
};

/** The document row only, inside the caller's transaction, so it commits together with whatever it is for. Render after. */
export async function createBillingDocRow(tx: Tx, input: IssueInput) {
  const billing = (await getSetting("billing")).value;
  const totals = calcTotals(input.lines);
  const year = Number(input.date.slice(0, 4));
  {
    const seq = await nextSeq(tx, input.kind, year);
    const [row] = await tx.insert(billingDoc).values({
      kind: input.kind, number: `${billing.prefixes[input.kind] ?? ""}${seq}`, year, seq, date: input.date, dueDate: input.dueDate ?? null,
      clientId: input.clientId, dealId: input.dealId ?? null, basedOnId: input.basedOnId ?? null,
      status: input.kind === "invoice" || input.kind === "quote" ? "draft" : "draft",
      lines: totals.lines as BillingLine[], total: totals.total.toFixed(2), vatTotal: totals.vat.toFixed(2), note: input.note ?? null, createdBy: input.userId,
    }).returning();
    await logActivity({
      clientId: input.clientId, dealId: input.dealId, type: "billing_doc", summary: `${docTitle(row.kind, row.number, row.date)} на ${formatRub(totals.total)} ₽`,
      refType: "billing_doc", refId: row.id, actorId: input.userId,
    }, tx);
    return row.id;
  }
}

export async function issueBillingDoc(input: IssueInput) {
  const id = await db.transaction((tx) => createBillingDocRow(tx, input));
  try {
    await renderBillingDoc(id, input.userId);
  } catch (e) {
    console.error("billing render failed", id, e);
    throw Object.assign(new Error(`Документ создан, но PDF не собрался: ${(e as Error).message}`), { docId: id });
  }
  return id;
}

/** Recompute paid sum and status of an invoice from its payments. */
export async function recalcInvoice(invoiceId: string, tx?: Tx): Promise<{ paid: number; status: string } | undefined> {
  if (!tx) return db.transaction((t) => recalcInvoice(invoiceId, t));
  // Row lock: concurrent payments for one invoice are summed one after another (no lost update).
  const [inv] = await tx.select().from(billingDoc).where(eq(billingDoc.id, invoiceId)).for("update");
  if (!inv || inv.kind !== "invoice") return;
  const [{ s }] = await tx.select({ s: sql<string | null>`sum(${payment.amount})` }).from(payment).where(eq(payment.invoiceId, invoiceId));
  const paid = Number(s ?? 0);
  const total = Number(inv.total);
  const status = inv.status === "cancelled" ? "cancelled" : paid >= total - 0.004 && total > 0 ? "paid" : paid > 0 ? "partial" : inv.status === "paid" || inv.status === "partial" ? "sent" : inv.status;
  await tx.update(billingDoc).set({ paidTotal: paid.toFixed(2), status, paidAt: status === "paid" ? inv.paidAt ?? new Date() : null }).where(eq(billingDoc.id, invoiceId));
  if (status === "paid" && inv.status !== "paid") {
    await logActivity({ clientId: inv.clientId, dealId: inv.dealId, type: "invoice_paid", summary: `Оплачен ${docTitle("invoice", inv.number, inv.date)}`, refType: "billing_doc", refId: inv.id }, tx);
  }
  return { paid, status };
}

export async function addPaymentInternal(input: { invoiceId: string | null; clientId: string | null; amount: number; date: string; purpose?: string | null; userId: string | null; source?: "manual" | "bank"; payerName?: string | null; payerInn?: string | null; docNumber?: string | null; importId?: string | null; fingerprint?: string | null }) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(payment).values({
      invoiceId: input.invoiceId, clientId: input.clientId, amount: input.amount.toFixed(2), date: input.date, purpose: input.purpose ?? null,
      payerName: input.payerName ?? null, payerInn: input.payerInn ?? null, docNumber: input.docNumber ?? null, source: input.source ?? "manual",
      importId: input.importId ?? null, fingerprint: input.fingerprint ?? null, createdBy: input.userId,
    }).onConflictDoNothing({ target: payment.fingerprint }).returning({ id: payment.id });
    if (!row) return null;
    if (input.clientId) {
      await logActivity({ clientId: input.clientId, type: "payment", summary: `Поступила оплата ${formatRub(input.amount)} ₽`, refType: "payment", refId: row.id, actorId: input.userId }, tx);
    }
    if (input.invoiceId) await recalcInvoice(input.invoiceId, tx);
    return row.id;
  });
}

/** Import a 1C bank statement: add incoming payments, match them to invoices by number in the purpose or by payer ИНН + amount. */
export async function importStatement(buf: Uint8Array, filename: string, userId: string) {
  const st = parseStatement(decodeStatement(buf));
  const co = (await getSetting("company")).value;
  const docs = incoming(st, { accounts: co.account ? [co.account] : [], inn: co.inn || null });
  const [imp] = await db.insert(bankImport).values({ filename, account: st.accounts[0] ?? null, dateFrom: st.dateFrom, dateTo: st.dateTo, total: docs.length, createdBy: userId }).returning();
  let added = 0, matched = 0;
  for (const d of docs) {
    const fingerprint = createHash("sha1").update([d.date, d.number, d.amount.toFixed(2), d.payerInn, d.payerAccount].join("|")).digest("hex");
    const [payer] = d.payerInn ? await db.select({ id: client.id }).from(client).where(and(eq(client.inn, d.payerInn), isNull(client.deletedAt))).limit(1) : [];
    const numbers = invoiceNumbersIn(d.purpose);
    const open = await db.select({ id: billingDoc.id, number: billingDoc.number, date: billingDoc.date, clientId: billingDoc.clientId, total: billingDoc.total, paid: billingDoc.paidTotal, status: billingDoc.status }).from(billingDoc)
      .where(and(eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), inArray(billingDoc.status, ["draft", "sent", "partial"]),
        payer ? eq(billingDoc.clientId, payer.id) : numbers.length ? sql`upper(${billingDoc.number}) in ${numbers}` : sql`false`))
      .orderBy(asc(billingDoc.date));
    // Linked only when exactly one invoice fits; otherwise the payment waits in «Оплаты» for a person to decide.
    const picked = pickInvoice(open, { numbers, amount: d.amount, date: d.receivedAt ?? d.date, payerKnown: !!payer });
    const invoiceId = picked?.id ?? null;
    const clientId = payer?.id ?? picked?.clientId ?? null;
    const id = await addPaymentInternal({
      invoiceId, clientId, amount: d.amount, date: d.receivedAt ?? d.date, purpose: d.purpose, userId, source: "bank",
      payerName: d.payerName, payerInn: d.payerInn, docNumber: d.number, importId: imp.id, fingerprint,
    });
    if (id) {
      added++;
      if (invoiceId) matched++;
    }
  }
  await db.update(bankImport).set({ added, matched }).where(eq(bankImport.id, imp.id));
  return { total: docs.length, added, matched, skipped: docs.length - added, importId: imp.id };
}

/** Daily: overdue invoices → remind the responsible person once (and again every `overdueRemindDays`). */
export async function overdueTick() {
  const billing = (await getSetting("billing")).value;
  const today = todayMsk();
  const again = new Date(Date.now() - Math.max(1, billing.overdueRemindDays) * 86_400_000);
  const rows = await db.select({ inv: billingDoc, clientName: client.name, clientOwner: client.ownerId, dealOwner: deal.ownerId })
    .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId)).leftJoin(deal, eq(deal.id, billingDoc.dealId))
    .where(and(eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), inArray(billingDoc.status, ["sent", "partial", "draft"]),
      lt(billingDoc.dueDate, today), ne(billingDoc.status, "cancelled"), or(isNull(billingDoc.remindedAt), lt(billingDoc.remindedAt, again))));
  const { notifyUsers } = await import("@/server/notify");
  const { escHtml } = await import("@/lib/html");
  const { emitEvent } = await import("@/server/automations/emit");
  let n = 0;
  for (const r of rows) {
    if (r.inv.status === "draft") continue;
    const debt = Number(r.inv.total) - Number(r.inv.paidTotal);
    const days = Math.round((new Date(`${today}T12:00:00Z`).getTime() - new Date(`${r.inv.dueDate}T12:00:00Z`).getTime()) / 86_400_000);
    await notifyUsers([r.dealOwner ?? r.clientOwner ?? r.inv.createdBy], "money",
      `💸 Просрочена оплата: <b>${escHtml(docTitle("invoice", r.inv.number, r.inv.date))}</b>\n${escHtml(r.clientName)} — долг ${formatRub(debt)} ₽, ${days} дн.`, `/billing/${r.inv.id}`).catch(() => undefined);
    await db.update(billingDoc).set({ remindedAt: new Date() }).where(eq(billingDoc.id, r.inv.id));
    await emitEvent("invoice.overdue", { invoiceId: r.inv.id, clientId: r.inv.clientId, dealId: r.inv.dealId, days });
    n++;
  }
  return { reminded: n };
}

/** A document went out by mail (SMTP accepted it): a draft becomes «отправлен». Called by the server, never the browser. */
export async function markBillingSent(id: string, actorId: string | null) {
  const [d] = await db.update(billingDoc).set({ status: "sent", sentAt: new Date() })
    .where(and(eq(billingDoc.id, id), eq(billingDoc.status, "draft"), isNull(billingDoc.deletedAt))).returning();
  if (!d) return;
  if (d.kind === "invoice") await recalcInvoice(id);
  await logActivity({ clientId: d.clientId, dealId: d.dealId, type: "billing_status", summary: `${docTitle(d.kind, d.number, d.date)}: отправлен`, refType: "billing_doc", refId: id, actorId });
}
