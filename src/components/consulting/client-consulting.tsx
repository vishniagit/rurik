import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { billAmount, formatMinutes, PACKAGE_STATUS_LABELS, STATUS_LABELS } from "@/lib/consulting/labels";
import { formatDateTime, formatDate } from "@/lib/format";
import { clientPackages, listConsultations } from "@/server/consulting/service";
import { BillButton, CancelPackageButton, PackageButton } from "./buttons";
import { BookButton } from "./consultation-dialog";
import { consultingOptions } from "./options";

/** Client card panel: package balance, upcoming and past consultations, what is not invoiced yet. */
export async function ClientConsulting({ clientId, meId, readOnly }: { clientId: string; meId: string; readOnly: boolean }) {
  const [rows, packages, unbilled, options] = await Promise.all([
    listConsultations({ clientId, view: "all" }, 8), clientPackages(clientId), listConsultations({ clientId, view: "unbilled" }), consultingOptions(meId),
  ]);
  const sum = unbilled.reduce((s, r) => s + billAmount(r.c), 0);
  const shown = packages.filter((p) => p.status === "active" || p.status === "used").slice(0, 4);
  return (
    <Card className="gap-3" data-testid="client-consulting">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-sm"><MessagesSquare className="size-4 text-primary" />Консультации</CardTitle>
        {!readOnly ? <BookButton options={options} clientId={clientId} variant="ghost" size="sm" /> : null}
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {shown.map((p) => (
          <div key={p.id} className="grid gap-1 rounded-lg border p-2.5" data-testid="package">
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">{p.title}</span>
              <span className={p.status === "active" ? "text-xs text-muted-foreground" : "text-xs font-medium text-destructive"}>{PACKAGE_STATUS_LABELS[p.status]}</span>
              {!readOnly && p.status === "active" ? <CancelPackageButton id={p.id} title={p.title} /> : null}
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden><div className="h-full rounded-full bg-primary" style={{ width: `${Math.min(100, (p.used / p.minutesTotal) * 100)}%` }} /></div>
            <div className="text-xs text-muted-foreground">Осталось {formatMinutes(Math.max(0, p.remaining))} из {formatMinutes(p.minutesTotal)}{p.validUntil ? ` · до ${formatDate(p.validUntil)}` : ""}</div>
          </div>
        ))}
        {rows.length ? (
          <ul className="grid gap-1">
            {rows.map(({ c }) => (
              <li key={c.id}>
                <Link href={`/consultations/${c.id}`} className="-mx-2 grid rounded-lg px-2 py-1.5 hover:bg-muted/60">
                  <span className="truncate">{c.topic}</span>
                  <span className="text-xs text-muted-foreground">{formatDateTime(c.startAt)} · {formatMinutes(c.durationMin)} · {STATUS_LABELS[c.status]}</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : <p className="text-xs text-muted-foreground">Консультаций пока не было</p>}
        {!readOnly ? (
          <div className="flex flex-wrap gap-2">
            <PackageButton clientId={clientId} />
            {unbilled.length ? <BillButton clientId={clientId} label={`Счёт за ${unbilled.length} (${new Intl.NumberFormat("ru-RU").format(sum)} ₽)`} /> : null}
          </div>
        ) : null}
        {rows.length ? <Link href={`/consultations?view=all&client=${clientId}`} className="text-xs text-primary hover:underline">Вся история →</Link> : null}
      </CardContent>
    </Card>
  );
}
