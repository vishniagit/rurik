import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { lastImports, listPayments, openInvoices } from "@/server/billing/queries";
import { PaymentsView } from "./view";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Оплаты" };

export default async function PaymentsPage({ searchParams }: PageProps<"/billing/payments">) {
  const me = await requireUser();
  const sp = await searchParams;
  const unlinked = sp.unlinked === "1";
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const scopeOwner = await ownerScope(me);
  const [rows, invoices, imports] = await Promise.all([listPayments({ unlinked, q, scopeOwner }), openInvoices(null, scopeOwner), lastImports()]);
  return (
    <PaymentsView
      isAdmin={me.role === "admin"} unlinked={unlinked} q={q ?? ""}
      rows={rows}
      invoices={invoices.map((i) => ({ id: i.id, label: `№ ${i.number} · ${i.clientName} · ${Number(i.total) - Number(i.paidTotal)} ₽` }))}
      imports={imports.map((i) => ({ id: i.id, filename: i.filename, at: i.createdAt.toISOString(), total: i.total, added: i.added, matched: i.matched }))}
    />
  );
}
