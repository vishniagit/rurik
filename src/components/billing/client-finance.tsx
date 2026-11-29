import Link from "next/link";
import { Wallet } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMoney } from "@/lib/crm/constants";
import { KIND_SHORT } from "@/lib/billing/calc";
import { formatDate } from "@/lib/format";
import { getSetting } from "@/lib/settings/store";
import { clientFinance, listProducts } from "@/server/billing/queries";
import { BillingStatusBadge } from "./badges";
import { IssueButton } from "./issue-dialog";

/** Client card side panel: what the client was invoiced, paid and owes, recent documents. */
export async function ClientFinance({ clientId }: { clientId: string }) {
  const [f, products, company] = await Promise.all([clientFinance(clientId), listProducts(), getSetting("company")]);
  const defaultVat = company.value.vatMode === "vat" ? (company.value.vatRate as 22) : null;
  return (
    <Card className="gap-3">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-sm"><Wallet className="size-4 text-primary" />Финансы</CardTitle>
        <IssueButton label="Счёт" kind="invoice" clientId={clientId} products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, price: p.price, vatRate: p.vatRate }))} initialLines={[]} defaultVat={defaultVat} variant="ghost" />
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {f.invoiced ? (
          <dl className="grid grid-cols-3 gap-2 text-center">
            <div><dt className="text-xs text-muted-foreground">Выставлено</dt><dd className="font-medium tabular">{formatMoney(f.invoiced)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Оплачено</dt><dd className="font-medium tabular">{formatMoney(f.paid)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Долг</dt><dd className={f.overdue ? "font-semibold text-destructive tabular" : "font-medium tabular"} data-testid="client-debt">{formatMoney(f.debt)}</dd></div>
          </dl>
        ) : <p className="text-xs text-muted-foreground">Счетов пока нет</p>}
        {f.docs.length ? (
          <ul className="grid gap-1">
            {f.docs.map((d) => (
              <li key={d.id}>
                <Link href={`/billing/${d.id}`} className="-mx-2 flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                  <span className="min-w-0 flex-1 truncate">{KIND_SHORT[d.kind]} № {d.number} <span className="text-muted-foreground">от {formatDate(d.date)}</span></span>
                  <span className="tabular text-xs">{formatMoney(d.total)}</span>
                  <BillingStatusBadge kind={d.kind} status={d.status} dueDate={d.dueDate} total={d.total} paidTotal={d.paidTotal} />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
        {f.docs.length ? <Link href={`/billing?client=${clientId}`} className="text-xs text-primary hover:underline">Все документы клиента →</Link> : null}
      </CardContent>
    </Card>
  );
}
