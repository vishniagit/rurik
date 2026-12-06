import "server-only";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { bankImport, billingDoc, client, deal, payment, product, user } from "@/db/schema";
import { todayMsk } from "./service";

export type DocFilter = { kind?: string; state?: string; q?: string; clientId?: string; dealId?: string; scopeOwner?: string | null };

/** «Финансы» shows at most this many documents; the default query takes one more to know that more exist. */
export const BILLING_LIMIT = 300;

export async function listBillingDocs(f: DocFilter, limit = BILLING_LIMIT + 1) {
  const today = todayMsk();
  const where: SQL[] = [isNull(billingDoc.deletedAt)];
  if (f.kind && ["quote", "invoice", "act", "contract"].includes(f.kind)) where.push(eq(billingDoc.kind, f.kind as "invoice"));
  if (f.clientId) where.push(eq(billingDoc.clientId, f.clientId));
  if (f.scopeOwner) where.push(eq(client.ownerId, f.scopeOwner));
  if (f.dealId) where.push(eq(billingDoc.dealId, f.dealId));
  if (f.state === "unpaid") where.push(eq(billingDoc.kind, "invoice"), inArray(billingDoc.status, ["draft", "sent", "partial"]));
  if (f.state === "overdue") where.push(eq(billingDoc.kind, "invoice"), inArray(billingDoc.status, ["sent", "partial"]), sql`${billingDoc.dueDate} < ${today}`);
  if (f.state === "paid") where.push(eq(billingDoc.status, "paid"));
  if (f.q?.trim()) {
    const q = `%${f.q.trim()}%`;
    where.push(or(ilike(billingDoc.number, q), ilike(client.name, q), ilike(client.inn, q))!);
  }
  return db.select({
    id: billingDoc.id, kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date, dueDate: billingDoc.dueDate, status: billingDoc.status,
    total: billingDoc.total, paidTotal: billingDoc.paidTotal, clientId: billingDoc.clientId, clientName: client.name, dealId: billingDoc.dealId, dealTitle: deal.title,
    documentId: billingDoc.documentId,
  }).from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId)).leftJoin(deal, eq(deal.id, billingDoc.dealId))
    .where(and(...where)).orderBy(desc(billingDoc.date), desc(billingDoc.seq)).limit(limit);
}

export async function billingSummary(scopeOwner: string | null = null) {
  const today = todayMsk();
  const own = scopeOwner ? sql`${billingDoc.clientId} in (select id from client where owner_id = ${scopeOwner})` : undefined;
  const [r] = await db.select({
    unpaid: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.status} in ('sent','partial')), 0)`,
    overdue: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.status} in ('sent','partial') and ${billingDoc.dueDate} < ${today}), 0)`,
    overdueCount: sql<number>`count(*) filter (where ${billingDoc.status} in ('sent','partial') and ${billingDoc.dueDate} < ${today})`,
    drafts: sql<number>`count(*) filter (where ${billingDoc.status} = 'draft')`,
  }).from(billingDoc).where(and(isNull(billingDoc.deletedAt), eq(billingDoc.kind, "invoice"), own));
  const [m] = await db.select({ s: sql<string>`coalesce(sum(${payment.amount}), 0)` }).from(payment)
    .where(and(sql`${payment.date} >= date_trunc('month', ${today}::date)`, scopeOwner ? sql`${payment.clientId} in (select id from client where owner_id = ${scopeOwner})` : undefined));
  return { unpaid: Number(r.unpaid), overdue: Number(r.overdue), overdueCount: Number(r.overdueCount), drafts: Number(r.drafts), paidThisMonth: Number(m.s) };
}

export async function getBillingDoc(id: string, scopeOwner: string | null = null) {
  const [row] = await db.select({ doc: billingDoc, clientName: client.name, clientEmail: client.email, dealTitle: deal.title, authorName: user.name })
    .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId)).leftJoin(deal, eq(deal.id, billingDoc.dealId)).leftJoin(user, eq(user.id, billingDoc.createdBy))
    .where(and(eq(billingDoc.id, id), isNull(billingDoc.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined));
  if (!row) return null;
  const [payments, related, base] = await Promise.all([
    db.select().from(payment).where(eq(payment.invoiceId, id)).orderBy(asc(payment.date)),
    db.select({ id: billingDoc.id, kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date, status: billingDoc.status }).from(billingDoc)
      .where(and(eq(billingDoc.basedOnId, id), isNull(billingDoc.deletedAt))),
    row.doc.basedOnId
      ? db.select({ id: billingDoc.id, kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date }).from(billingDoc).where(eq(billingDoc.id, row.doc.basedOnId))
      : Promise.resolve([]),
  ]);
  return { ...row, payments, related, base: base[0] ?? null };
}

export async function listPayments(f: { unlinked?: boolean; q?: string; scopeOwner?: string | null }, limit = 300) {
  const where: SQL[] = [];
  if (f.scopeOwner) where.push(sql`${payment.clientId} in (select id from client where owner_id = ${f.scopeOwner})`);
  if (f.unlinked) where.push(isNull(payment.invoiceId));
  if (f.q?.trim()) where.push(or(ilike(payment.payerName, `%${f.q.trim()}%`), ilike(payment.purpose, `%${f.q.trim()}%`), ilike(payment.payerInn, `%${f.q.trim()}%`))!);
  return db.select({
    id: payment.id, amount: payment.amount, date: payment.date, purpose: payment.purpose, payerName: payment.payerName, payerInn: payment.payerInn,
    source: payment.source, invoiceId: payment.invoiceId, invoiceNumber: billingDoc.number, clientId: payment.clientId, clientName: client.name,
  }).from(payment).leftJoin(billingDoc, eq(billingDoc.id, payment.invoiceId)).leftJoin(client, eq(client.id, payment.clientId))
    .where(where.length ? and(...where) : undefined).orderBy(desc(payment.date), desc(payment.createdAt)).limit(limit);
}

export async function openInvoices(clientId?: string | null, scopeOwner: string | null = null) {
  return db.select({ id: billingDoc.id, number: billingDoc.number, date: billingDoc.date, total: billingDoc.total, paidTotal: billingDoc.paidTotal, clientName: client.name })
    .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId))
    .where(and(eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), inArray(billingDoc.status, ["draft", "sent", "partial"]), clientId ? eq(billingDoc.clientId, clientId) : undefined, scopeOwner ? eq(client.ownerId, scopeOwner) : undefined))
    .orderBy(desc(billingDoc.date)).limit(200);
}

export async function lastImports() {
  return db.select().from(bankImport).orderBy(desc(bankImport.createdAt)).limit(5);
}

/** Who owes how much: open invoices grouped by client, with the overdue part and the oldest due date. */
export async function receivables(scopeOwner: string | null = null) {
  const today = todayMsk();
  const rows = await db.select({
    clientId: client.id, clientName: client.name, ownerName: user.name,
    debt: sql<string>`sum(${billingDoc.total} - ${billingDoc.paidTotal})`,
    overdue: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.dueDate} < ${today}), 0)`,
    invoices: sql<number>`count(*)`,
    oldestDue: sql<string | null>`min(${billingDoc.dueDate})`,
  }).from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId)).leftJoin(user, eq(user.id, client.ownerId))
    .where(and(eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), inArray(billingDoc.status, ["sent", "partial"]), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined))
    .groupBy(client.id, client.name, user.name)
    .orderBy(sql`sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.dueDate} < ${today}) desc nulls last`, sql`sum(${billingDoc.total} - ${billingDoc.paidTotal}) desc`);
  return rows.map((r) => ({ ...r, debt: Number(r.debt), overdue: Number(r.overdue), invoices: Number(r.invoices) }));
}

export async function clientFinance(clientId: string) {
  const today = todayMsk();
  const [s] = await db.select({
    invoiced: sql<string>`coalesce(sum(${billingDoc.total}) filter (where ${billingDoc.status} <> 'cancelled'), 0)`,
    paid: sql<string>`coalesce(sum(${billingDoc.paidTotal}), 0)`,
    debt: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.status} in ('sent','partial')), 0)`,
    overdue: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.status} in ('sent','partial') and ${billingDoc.dueDate} < ${today}), 0)`,
  }).from(billingDoc).where(and(eq(billingDoc.clientId, clientId), eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt)));
  const docs = await listBillingDocs({ clientId }, 6);
  return { invoiced: Number(s.invoiced), paid: Number(s.paid), debt: Number(s.debt), overdue: Number(s.overdue), docs };
}

export async function listProducts(opts: { q?: string; archived?: boolean } = {}) {
  const where: SQL[] = [isNull(product.deletedAt), eq(product.isActive, !opts.archived)];
  if (opts.q?.trim()) where.push(or(ilike(product.name, `%${opts.q.trim()}%`), ilike(product.sku, `%${opts.q.trim()}%`))!);
  return db.select().from(product).where(and(...where)).orderBy(asc(product.name)).limit(1000);
}
