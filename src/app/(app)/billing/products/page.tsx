import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { listProducts } from "@/server/billing/queries";
import { ProductsView } from "./view";

export const metadata: Metadata = { title: "Товары и услуги" };

export default async function ProductsPage({ searchParams }: PageProps<"/billing/products">) {
  const me = await requireUser();
  const sp = await searchParams;
  const archived = sp.archived === "1";
  const q = typeof sp.q === "string" ? sp.q : undefined;
  const [rows, company] = await Promise.all([listProducts({ q, archived }), getSetting("company")]);
  return (
    <ProductsView
      isAdmin={me.role === "admin"} archived={archived} q={q ?? ""}
      defaultVat={company.value.vatMode === "vat" ? String(company.value.vatRate) : "none"}
      rows={rows.map((p) => ({ id: p.id, name: p.name, sku: p.sku, kind: p.kind, unit: p.unit, price: p.price, vatRate: p.vatRate, description: p.description }))}
    />
  );
}
