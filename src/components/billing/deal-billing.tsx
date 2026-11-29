"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, ReceiptText } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { KIND_LABELS, KIND_SHORT, formatRub, type VatRate } from "@/lib/billing/calc";
import { formatDate } from "@/lib/format";
import { saveDealItems } from "@/server/billing/actions";
import { BillingStatusBadge } from "./badges";
import { IssueDialog, type InitLine, type Kind } from "./issue-dialog";
import { LinesEditor, newLine, toPayload, type EditLine, type ProductOption } from "./lines-editor";

type DocRow = { id: string; kind: Kind; number: string; date: string; dueDate: string | null; status: string; total: string; paidTotal: string };

/** Deal page: line items (sum of the deal) + КП / счёт / акт / договор from them. */
export function DealBilling({ dealId, clientId, items, products, docs, defaultVat }: {
  dealId: string; clientId: string; items: InitLine[]; products: ProductOption[]; docs: DocRow[]; defaultVat: VatRate;
}) {
  const router = useRouter();
  const toEdit = (l: InitLine): EditLine => ({ key: crypto.randomUUID(), productId: l.productId ?? null, name: l.name, unit: l.unit, qty: String(l.qty), price: String(l.price), discountPct: String(l.discountPct), vatRate: l.vatRate });
  const [lines, setLines] = useState<EditLine[]>(items.length ? items.map(toEdit) : []);
  const [dirty, setDirty] = useState(false);
  const [issue, setIssue] = useState<Kind | null>(null);
  const [pending, start] = useTransition();
  const save = () => start(async () => {
    const r = await saveDealItems(dealId, toPayload(lines));
    (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
    if (r.ok) { setDirty(false); router.refresh(); }
  });
  const current: InitLine[] = toPayload(lines).map((l) => ({ ...l, vatRate: lines.find((x) => x.name.trim() === l.name)?.vatRate ?? null }));
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-sm"><ReceiptText className="size-4" />Товары, услуги и документы</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4">
        {lines.length ? (
          <LinesEditor lines={lines} onChange={(l) => { setLines(l); setDirty(true); }} products={products} defaultVat={defaultVat} />
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            Позиций нет — сумма сделки задаётся вручную.
            <Button variant="outline" size="sm" onClick={() => { setLines([newLine(defaultVat)]); setDirty(true); }}>Добавить позиции</Button>
          </div>
        )}
        {dirty ? (
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить позиции</Button>
            <Button size="sm" variant="ghost" onClick={() => { setLines(items.map(toEdit)); setDirty(false); }}>Отменить</Button>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-2 border-t pt-3">
          {(["quote", "invoice", "act", "contract"] as Kind[]).map((k) => (
            <Button key={k} variant="outline" size="sm" disabled={dirty} title={dirty ? "Сначала сохраните позиции" : undefined} onClick={() => setIssue(k)}>
              {{ quote: "КП", invoice: "Выставить счёт", act: "Акт", contract: "Договор" }[k]}
            </Button>
          ))}
        </div>
        {docs.length ? (
          <ul className="grid gap-1 text-sm">
            {docs.map((d) => (
              <li key={d.id}>
                <Link href={`/billing/${d.id}`} className="-mx-2 flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
                  <span className="min-w-0 flex-1 truncate">{KIND_SHORT[d.kind]} № {d.number} <span className="text-muted-foreground">от {formatDate(d.date)}</span></span>
                  <span className="tabular">{formatRub(Number(d.total))} ₽</span>
                  <BillingStatusBadge kind={d.kind} status={d.status} dueDate={d.dueDate} total={d.total} paidTotal={d.paidTotal} />
                </Link>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
      {issue ? (
        <IssueDialog open onOpenChange={(o) => !o && setIssue(null)} kind={issue} clientId={clientId} dealId={dealId} products={products}
          initialLines={current} defaultVat={defaultVat} title={KIND_LABELS[issue]} />
      ) : null}
    </Card>
  );
}
