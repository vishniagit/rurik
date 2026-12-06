import Link from "next/link";
import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { BillButton } from "@/components/consulting/buttons";
import { BookButton } from "@/components/consulting/consultation-dialog";
import { consultingOptions } from "@/components/consulting/options";
import { Card, CardContent } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { billAmount, FORMAT_LABELS, formatMinutes, STATUS_LABELS } from "@/lib/consulting/labels";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { listConsultations } from "@/server/consulting/service";
import { clientOptions } from "@/server/crm";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Консультации" };

const VIEWS = [["upcoming", "Запланированные"], ["past", "Прошедшие"], ["unbilled", "Без счёта"], ["all", "Все"]] as const;

export default async function ConsultationsPage({ searchParams }: PageProps<"/consultations">) {
  const me = await requireUser();
  const sp = await searchParams;
  const view = VIEWS.find(([k]) => k === sp.view)?.[0] ?? "upcoming";
  const mine = sp.mine === "1";
  const clientId = typeof sp.client === "string" && /^[0-9a-f-]{36}$/.test(sp.client) ? sp.client : undefined;
  const [rows, options, clients] = await Promise.all([
    listConsultations({ view, clientId, consultantId: mine ? me.id : undefined, scopeOwner: await ownerScope(me) }), consultingOptions(me.id), clientOptions(),
  ]);
  const readOnly = me.role === "observer";
  const href = (v: string, m = mine) => `/consultations?view=${v}${m ? "&mine=1" : ""}${clientId ? `&client=${clientId}` : ""}`;
  const groups = view === "unbilled" ? [...new Map(rows.map((r) => [r.c.clientId, r.clientName])).entries()] : [];
  const chip = (active: boolean) => cn("rounded-full border px-3 py-1 text-sm", active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted");
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4">
      <PageHeader title="Консультации" description="Запись клиентов, итоги встреч, абонементы и счета"
        actions={readOnly ? undefined : <BookButton options={options} clients={clients} clientId={clientId} label="Записать на консультацию" />} />
      <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Какие показать">
        {VIEWS.map(([k, l]) => <Link key={k} href={href(k)} aria-current={view === k ? "true" : undefined} className={chip(view === k)}>{l}</Link>)}
        <Link href={href(view, !mine)} aria-current={mine ? "true" : undefined} className={cn(chip(mine), "ml-auto")}>Только мои</Link>
      </div>
      {view === "unbilled" && !readOnly ? groups.map(([id, name]) => {
        const own = rows.filter((r) => r.c.clientId === id);
        return (
          <div key={id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3">
            <Link href={`/clients/${id}`} className="font-medium hover:underline">{name}</Link>
            <span className="text-sm text-muted-foreground">{own.length} конс. на {new Intl.NumberFormat("ru-RU").format(own.reduce((s, r) => s + billAmount(r.c), 0))} ₽</span>
            <span className="ml-auto"><BillButton clientId={id} /></span>
          </div>
        );
      }) : null}
      <Card className="py-0">
        <CardContent className="px-0">
          {rows.length === 0 ? (
            <p className="p-8 text-center text-sm text-muted-foreground">{view === "unbilled" ? "Всё выставлено в счета или списано из абонементов" : "Консультаций нет"}</p>
          ) : (
            <ul className="divide-y">
              {rows.map(({ c, clientName, consultantName, invoiceNumber, packageTitle }) => (
                <li key={c.id} data-testid="consultation-row">
                  <Link href={`/consultations/${c.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-muted/50">
                    <span className="w-40 shrink-0 text-sm font-medium tabular">{formatDateTime(c.startAt)}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{c.topic}</span>
                      <span className="block truncate text-xs text-muted-foreground">{clientName} · {consultantName ?? "без консультанта"} · {FORMAT_LABELS[c.format].toLowerCase()} · {formatMinutes(c.durationMin)}</span>
                    </span>
                    <span className={cn("text-xs", c.status === "no_show" ? "text-destructive" : "text-muted-foreground")}>{STATUS_LABELS[c.status]}</span>
                    <span className="w-36 text-right text-xs text-muted-foreground">
                      {c.packageId ? `абонемент «${packageTitle}»${billAmount(c) > 0 && c.billable ? ` + ${invoiceNumber ? `счёт № ${invoiceNumber}` : `${new Intl.NumberFormat("ru-RU").format(billAmount(c))} ₽`}` : ""}` : invoiceNumber ? `счёт № ${invoiceNumber}` : c.billable && Number(c.price) > 0 ? `${new Intl.NumberFormat("ru-RU").format(Number(c.price))} ₽` : "бесплатно"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
