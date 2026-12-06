"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useTransition } from "react";
import { Landmark, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TimeAgo } from "@/components/app/time-ago";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { importBankStatement, linkPayment } from "@/server/billing/actions";
import { SearchBox } from "../search-box";

type Row = {
  id: string; amount: string; date: string; purpose: string | null; payerName: string | null; payerInn: string | null; source: string;
  invoiceId: string | null; invoiceNumber: string | null; clientId: string | null; clientName: string | null;
};

export function PaymentsView({ isAdmin, rows, invoices, imports, unlinked, q }: {
  isAdmin: boolean; rows: Row[]; invoices: { id: string; label: string }[];
  imports: { id: string; filename: string; at: string; total: number; added: number; matched: number }[]; unlinked: boolean; q: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4">
      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Landmark className="size-5" />Банковская выписка</CardTitle>
            <CardDescription>
              Выгрузите в интернет-банке выписку «для 1С» (файл kl_to_1c.txt) и загрузите сюда. Поступления привяжутся к счетам по номеру в назначении платежа
              или по ИНН плательщика и сумме. Повторная загрузка той же выписки не задвоит платежи.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3">
            <input ref={fileRef} type="file" accept=".txt,text/plain" className="sr-only" aria-label="Файл выписки" data-testid="bank-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const fd = new FormData();
                fd.set("file", f);
                start(async () => {
                  const r = await importBankStatement(fd);
                  (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
                  if (fileRef.current) fileRef.current.value = "";
                  router.refresh();
                });
              }} />
            <Button className="w-fit" disabled={pending} onClick={() => fileRef.current?.click()}>{pending ? <Loader2 className="animate-spin" /> : <Upload />}Загрузить выписку</Button>
            {imports.length ? (
              <ul className="grid gap-0.5 text-xs text-muted-foreground">
                {imports.map((i) => <li key={i.id}><TimeAgo date={i.at} /> — {i.filename}: поступлений {i.total}, новых {i.added}, привязано {i.matched}</li>)}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Link href="/billing/payments" aria-current={!unlinked ? "true" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", !unlinked ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>Все</Link>
        <Link href="/billing/payments?unlinked=1" aria-current={unlinked ? "true" : undefined} className={cn("rounded-full border px-3 py-1 text-sm", unlinked ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>Без счёта</Link>
        <SearchBox defaultValue={q} placeholder="Плательщик, назначение, ИНН" />
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Оплат пока нет</p> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Список оплат">
              <Table>
                <TableHeader><TableRow><TableHead>Дата</TableHead><TableHead>Плательщик</TableHead><TableHead className="text-right">Сумма</TableHead><TableHead>Счёт</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.id} data-testid="payment-row">
                      <TableCell className="whitespace-nowrap">{formatDate(r.date)}</TableCell>
                      <TableCell className="max-w-md">
                        {r.clientId ? <Link href={`/clients/${r.clientId}`} className="font-medium hover:underline">{r.clientName}</Link> : <span className="font-medium">{r.payerName ?? "—"}</span>}
                        {r.payerInn ? <span className="ml-1 text-xs text-muted-foreground">ИНН {r.payerInn}</span> : null}
                        {r.purpose ? <div className="truncate text-xs text-muted-foreground" title={r.purpose}>{r.purpose}</div> : null}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular">{formatMoney(r.amount)}</TableCell>
                      <TableCell>
                        {r.invoiceId ? (
                          <span className="inline-flex items-center gap-2">
                            <Link href={`/billing/${r.invoiceId}`} className="hover:underline">№ {r.invoiceNumber}</Link>
                            {isAdmin ? (
                              <button type="button" disabled={pending} className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                                onClick={() => { if (confirm(`Отвязать платёж от счёта № ${r.invoiceNumber}? Счёт снова станет неоплаченным, платёж можно будет привязать к другому.`)) start(async () => { const res = await linkPayment(r.id, null); (res.ok ? toast.success : toast.error)(res.message ?? res.error ?? ""); router.refresh(); }); }}>
                                Отвязать
                              </button>
                            ) : null}
                          </span>
                        ) : (
                          <select
                            className="h-8 max-w-56 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30" defaultValue="" aria-label="Привязать к счёту" disabled={pending}
                            onChange={(e) => e.target.value && start(async () => { const res = await linkPayment(r.id, e.target.value); (res.ok ? toast.success : toast.error)(res.message ?? res.error ?? ""); router.refresh(); })}
                          >
                            <option value="">Привязать к счёту…</option>
                            {invoices.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
                          </select>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
