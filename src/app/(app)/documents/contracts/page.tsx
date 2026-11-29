import Link from "next/link";
import type { Metadata } from "next";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { PageHeader } from "@/components/app/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listContracts } from "@/server/documents/contracts";
import { todayMsk } from "@/server/billing/service";

export const metadata: Metadata = { title: "Договоры и сроки" };

const FILTERS = [["active", "Действующие"], ["expiring", "Истекают за 30 дней"], ["expired", "Истекли"], ["all", "Все"]] as const;

export default async function ContractsPage({ searchParams }: PageProps<"/documents/contracts">) {
  await requireUser();
  const sp = await searchParams;
  const f = (FILTERS.find(([k]) => k === sp.f)?.[0] ?? "active") as (typeof FILTERS)[number][0];
  const rows = await listContracts(f);
  const today = todayMsk();
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Link href="/documents" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Документы</Link>
      <PageHeader title="Договоры и сроки" description="Claude находит в загруженных договорах срок действия и сумму; за 30 и 7 дней до окончания приходит напоминание" />
      <div className="flex flex-wrap gap-1" role="group" aria-label="Фильтр">
        {FILTERS.map(([k, l]) => (
          <Link key={k} href={`/documents/contracts?f=${k}`} aria-current={f === k ? "true" : undefined}
            className={cn("rounded-full border px-3 py-1 text-sm", f === k ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>{l}</Link>
        ))}
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Договоров нет. Загрузите договор в «Документы» — срок определится сам (нужен ключ Claude) или укажите его вручную на странице документа.</p> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Договоры">
              <Table>
                <TableHeader><TableRow><TableHead>Договор</TableHead><TableHead>Клиент</TableHead><TableHead>Действует до</TableHead><TableHead className="text-right">Сумма</TableHead><TableHead>Продление</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const left = r.contractEnd ? Math.round((new Date(`${r.contractEnd}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000) : null;
                    return (
                      <TableRow key={r.id}>
                        <TableCell><Link href={`/documents/${r.id}`} className="font-medium hover:underline">{r.title}</Link>{r.contract?.subject ? <div className="max-w-md truncate text-xs text-muted-foreground">{r.contract.subject}</div> : null}</TableCell>
                        <TableCell>{r.clientId ? <Link href={`/clients/${r.clientId}`} className="hover:underline">{r.clientName}</Link> : <span className="text-muted-foreground">{r.contract?.counterparty ?? "—"}</span>}</TableCell>
                        <TableCell className={cn(left !== null && left < 0 ? "text-muted-foreground" : left !== null && left <= 30 ? "font-medium text-destructive" : "")}>
                          {r.contractEnd ? `${formatDate(r.contractEnd)}${left !== null ? (left >= 0 ? ` (${left} дн.)` : " — истёк") : ""}` : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular">{r.contract?.amount != null ? formatMoney(r.contract.amount) : "—"}</TableCell>
                        <TableCell className="text-sm text-muted-foreground">{r.contract?.autoRenewal ? "авто" : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
