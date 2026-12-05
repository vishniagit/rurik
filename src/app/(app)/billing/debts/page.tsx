import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { receivables } from "@/server/billing/queries";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Должники" };

export default async function DebtsPage() {
  const me = await requireUser();
  const rows = await receivables(await ownerScope(me));
  const total = rows.reduce((s, r) => s + r.debt, 0);
  const overdue = rows.reduce((s, r) => s + r.overdue, 0);
  return (
    <div className="grid gap-4">
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)] sm:max-w-md">
        <div className="bg-card px-4 py-3"><div className="text-xs text-muted-foreground">Всего должны</div><div className="text-lg font-semibold tabular">{formatMoney(total)}</div></div>
        <div className="bg-card px-4 py-3"><div className="text-xs text-muted-foreground">Из них просрочено</div><div className={overdue ? "text-lg font-semibold text-destructive tabular" : "text-lg font-semibold tabular"}>{formatMoney(overdue)}</div></div>
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? <p className="p-8 text-center text-sm text-muted-foreground">Неоплаченных выставленных счетов нет 🎉</p> : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Должники">
              <Table>
                <TableHeader><TableRow><TableHead>Клиент</TableHead><TableHead className="text-right">Долг</TableHead><TableHead className="text-right">Просрочено</TableHead><TableHead>Счетов</TableHead><TableHead>Самый ранний срок</TableHead><TableHead>Ответственный</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.clientId}>
                      <TableCell><Link href={`/billing?client=${r.clientId}&state=unpaid`} className="font-medium hover:underline">{r.clientName}</Link></TableCell>
                      <TableCell className="text-right tabular">{formatMoney(r.debt)}</TableCell>
                      <TableCell className={r.overdue ? "text-right font-medium text-destructive tabular" : "text-right text-muted-foreground tabular"}>{r.overdue ? formatMoney(r.overdue) : "—"}</TableCell>
                      <TableCell className="tabular">{r.invoices}</TableCell>
                      <TableCell>{r.oldestDue ? formatDate(r.oldestDue) : "—"}</TableCell>
                      <TableCell className="text-muted-foreground">{r.ownerName ?? "—"}</TableCell>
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
