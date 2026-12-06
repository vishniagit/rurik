import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { PageHeader } from "@/components/app/page-header";
import { BillingStatusBadge, KIND_ICONS } from "@/components/billing/badges";
import { IssueButton } from "@/components/billing/issue-dialog";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { KIND_LABELS, KIND_SHORT } from "@/lib/billing/calc";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { getSetting } from "@/lib/settings/store";
import { cn } from "@/lib/utils";
import { clientOptions } from "@/server/crm";
import { BILLING_LIMIT, billingSummary, listBillingDocs, listProducts } from "@/server/billing/queries";
import { SearchBox } from "../search-box";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Финансы" };

const KINDS = [["", "Все"], ["invoice", "Счета"], ["quote", "КП"], ["act", "Акты"], ["contract", "Договоры"]] as const;
const STATES = [["", "Любой статус"], ["unpaid", "Не оплачены"], ["overdue", "Просрочены"], ["paid", "Оплачены"]] as const;

export default async function BillingPage({ searchParams }: PageProps<"/billing">) {
  const me = await requireUser();
  const sp = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const f = { kind: str(sp.kind), state: str(sp.state), q: str(sp.q), clientId: str(sp.client), scopeOwner: await ownerScope(me) };
  const [found, sum, clients, products, company] = await Promise.all([listBillingDocs(f), billingSummary(f.scopeOwner), clientOptions(), listProducts(), getSetting("company")]);
  const rows = found.slice(0, BILLING_LIMIT);
  const link = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ kind: f.kind, state: f.state, q: f.q, client: f.clientId, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/billing${p.size ? `?${p}` : ""}`;
  };
  const defaultVat = company.value.vatMode === "vat" ? (company.value.vatRate as 22) : null;
  const noCompany = !company.value.name || !company.value.inn;
  return (
    <>
      <PageHeader title="Финансы" description="Коммерческие предложения, счета, акты и договоры"
        actions={<IssueButton label="Новый документ" variant="default" size="default" kind="invoice" clients={clients} products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, price: p.price, vatRate: p.vatRate }))} initialLines={[]} defaultVat={defaultVat} />} />
      {noCompany ? (
        <div role="status" className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          Чтобы выставлять документы, заполните реквизиты своей компании: <Link href="/settings/company" className="font-medium underline">Настройки → Реквизиты и документы</Link>.
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)] sm:grid-cols-4">
        <Stat label="Ждём оплату" value={formatMoney(sum.unpaid)} />
        <Stat label="Просрочено" value={formatMoney(sum.overdue)} tone={sum.overdue ? "bad" : undefined} hint={sum.overdueCount ? `${sum.overdueCount} сч.` : undefined} />
        <Stat label="Оплачено в этом месяце" value={formatMoney(sum.paidThisMonth)} />
        <Stat label="Черновики счетов" value={String(sum.drafts)} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Тип">
          {KINDS.map(([k, l]) => <Chip key={k} href={link({ kind: k || undefined })} active={(f.kind ?? "") === k}>{l}</Chip>)}
        </div>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Статус">
          {STATES.map(([k, l]) => <Chip key={k} href={link({ state: k || undefined })} active={(f.state ?? "") === k}>{l}</Chip>)}
        </div>
        <SearchBox defaultValue={f.q ?? ""} />
      </div>
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">Документов пока нет. Создайте счёт из сделки, карточки клиента или кнопкой «Новый документ».</p>
          ) : (
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Список документов">
              <Table>
                <TableHeader>
                  <TableRow><TableHead>Документ</TableHead><TableHead>Клиент</TableHead><TableHead className="text-right">Сумма</TableHead><TableHead>Статус</TableHead><TableHead>Срок</TableHead></TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => {
                    const Icon = KIND_ICONS[r.kind];
                    return (
                      <TableRow key={r.id}>
                        <TableCell>
                          <Link href={`/billing/${r.id}`} className="flex items-center gap-2 font-medium hover:underline">
                            <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={KIND_LABELS[r.kind]} />
                            {KIND_SHORT[r.kind]} № {r.number}
                          </Link>
                          <span className="text-xs text-muted-foreground">от {formatDate(r.date)}{r.dealTitle ? ` · ${r.dealTitle}` : ""}</span>
                        </TableCell>
                        <TableCell><Link href={`/clients/${r.clientId}`} className="hover:underline">{r.clientName}</Link></TableCell>
                        <TableCell className="text-right tabular">
                          {formatMoney(r.total)}
                          {r.kind === "invoice" && Number(r.paidTotal) > 0 && Number(r.paidTotal) < Number(r.total) ? <div className="text-xs text-muted-foreground">оплачено {formatMoney(r.paidTotal)}</div> : null}
                        </TableCell>
                        <TableCell><BillingStatusBadge kind={r.kind} status={r.status} dueDate={r.dueDate} total={r.total} paidTotal={r.paidTotal} /></TableCell>
                        <TableCell className="text-sm text-muted-foreground">{r.dueDate && r.kind !== "act" ? formatDate(r.dueDate) : "—"}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      {found.length > BILLING_LIMIT ? <p className="text-sm text-muted-foreground">Показаны последние {BILLING_LIMIT} документов — уточните поиск или фильтры, чтобы найти более ранние.</p> : null}
    </>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: "bad"; hint?: string }) {
  return (
    <div className="min-w-0 bg-card px-4 py-3">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 truncate text-lg leading-tight font-semibold tracking-tight tabular", tone === "bad" && "text-destructive")}>{value}</div>
      {hint ? <div className="text-xs text-muted-foreground">{hint}</div> : null}
    </div>
  );
}

function Chip({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} aria-current={active ? "true" : undefined}
      className={cn("rounded-full border px-3 py-1 text-sm transition-colors", active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
      {children}
    </Link>
  );
}
