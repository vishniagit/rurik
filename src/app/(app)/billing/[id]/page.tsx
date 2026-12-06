import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { getBillingDoc, listProducts } from "@/server/billing/queries";
import { docTitle } from "@/server/billing/service";
import { mailAccountsForUser } from "@/server/mail/queries";
import { db } from "@/db";
import { contact, documentVersion, document } from "@/db/schema";
import { and, desc, eq } from "drizzle-orm";
import { BillingDocView } from "./doc-view";
import { billingInScope, ownerScope } from "@/server/scope";

export async function generateMetadata({ params }: PageProps<"/billing/[id]">): Promise<Metadata> {
  const me = await requireUser();
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) && (await billingInScope(me, id)) ? await getBillingDoc(id) : null;
  return { title: d ? docTitle(d.doc.kind, d.doc.number, d.doc.date) : "Документ" };
}

export default async function BillingDocPage({ params }: PageProps<"/billing/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await getBillingDoc(id, await ownerScope(me));
  if (!d) notFound();
  const [accounts, primary, file, products, company] = await Promise.all([
    mailAccountsForUser(me.id),
    db.select({ name: contact.name, email: contact.email }).from(contact).where(eq(contact.clientId, d.doc.clientId)).orderBy(desc(contact.isPrimary)).limit(1),
    d.doc.documentId
      ? db.select({ filename: documentVersion.filename, version: document.version }).from(document)
          .innerJoin(documentVersion, and(eq(documentVersion.documentId, document.id), eq(documentVersion.version, document.version))).where(eq(document.id, d.doc.documentId))
      : Promise.resolve([]),
    listProducts(), getSetting("company"),
  ]);
  const doc = d.doc;
  return (
    <BillingDocView
      isAdmin={me.role === "admin"}
      doc={{
        id: doc.id, kind: doc.kind, number: doc.number, date: doc.date, dueDate: doc.dueDate, status: doc.status, total: doc.total, vatTotal: doc.vatTotal,
        paidTotal: doc.paidTotal, lines: doc.lines, note: doc.note, documentId: doc.documentId, clientId: doc.clientId, dealId: doc.dealId,
        sentAt: doc.sentAt?.toISOString() ?? null, title: docTitle(doc.kind, doc.number, doc.date),
      }}
      fileName={file[0]?.filename ?? null}
      fileVersion={file[0]?.version ?? 1}
      clientName={d.clientName} dealTitle={d.dealTitle} authorName={d.authorName}
      recipient={{ email: primary[0]?.email ?? d.clientEmail ?? "", name: primary[0]?.name ?? "" }}
      payments={d.payments.map((p) => ({ id: p.id, amount: p.amount, date: p.date, purpose: p.purpose, source: p.source, payerName: p.payerName }))}
      related={d.related} base={d.base}
      accounts={accounts.map((a) => ({ id: a.id, email: a.email }))}
      products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, price: p.price, vatRate: p.vatRate }))}
      defaultVat={company.value.vatMode === "vat" ? (company.value.vatRate as 22) : null}
    />
  );
}
