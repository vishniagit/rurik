import type { Metadata } from "next";
import Link from "next/link";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BarList, ColumnChart } from "@/components/charts/bars";
import { PageHeader } from "@/components/app/page-header";
import { requireUser } from "@/lib/auth/session";
import { formatMoney, plural } from "@/lib/crm/constants";
import { formatAgo } from "@/lib/format";
import { lossReasons, reportsData, moneyReport } from "@/server/reports";
import { consultingReport } from "@/server/consulting/service";
import { formatMinutes } from "@/lib/consulting/labels";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Отчёты" };
const monthLabel = (m: string) => new Intl.DateTimeFormat("ru-RU", { month: "short", timeZone: "UTC" }).format(new Date(`${m}-15T00:00:00Z`)).replace(".", "");
const SOURCE = { email: "Почта", telegram: "Telegram", manual: "Вручную", document: "Документы" } as Record<string, string>;

export default async function ReportsPage() {
  const me = await requireUser();
  const scope = await ownerScope(me);
  const [r, money, lost, consulting] = await Promise.all([reportsData(6, scope), moneyReport(6, scope), lossReasons(scope), consultingReport(scope, 3)]);
  const total = r.revenue.reduce((a, x) => a + x.sum, 0);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Отчёты" description="Продажи, работа команды и источники обращений" />
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)] md:grid-cols-4">
        {[
          ["Выручка за 6 месяцев", formatMoney(total)],
          ["Выигранных сделок", String(r.revenue.reduce((a, x) => a + x.n, 0))],
          ["Средний цикл сделки", r.cycleDays !== null ? `${r.cycleDays} ${plural(r.cycleDays, "день", "дня", "дней")}` : "—"],
          ["Давно без контакта", String(r.dormant.length)],
        ].map(([l, v]) => (
          <div key={l} className="min-w-0 bg-card px-4 py-3"><div className="truncate text-xs text-muted-foreground">{l}</div><div className="mt-1 truncate text-xl leading-tight font-semibold tracking-tight tabular">{v}</div></div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle className="text-base">Выручка по выигранным сделкам</CardTitle><CardDescription>По месяцам закрытия, ₽</CardDescription></CardHeader>
          <CardContent><ColumnChart title="Выручка по месяцам" data={r.revenue.map((x) => ({ label: monthLabel(x.m), value: x.sum, display: formatMoney(x.sum), hint: `${x.n} ${plural(x.n, "сделка", "сделки", "сделок")}` }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Консультации за 3 месяца</CardTitle><CardDescription>Проведённые часы по консультантам</CardDescription></CardHeader>
          <CardContent><BarList title="Часы консультантов" data={consulting.map((x) => ({ label: x.name ?? "Не назначен", value: x.minutes, display: `${formatMinutes(x.minutes)} · ${x.sessions} конс.${x.unbilled ? ` · не выставлено ${formatMoney(x.unbilled)}` : ""}` }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Почему отказываются</CardTitle><CardDescription>Проигранные сделки за 6 месяцев</CardDescription></CardHeader>
          <CardContent><BarList title="Причины отказа" data={lost.map((x) => ({ label: x.reason, value: x.n, display: String(x.n) }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Поступления денег</CardTitle><CardDescription>Оплаты по месяцам, ₽ (под столбцом — сколько выставлено счетов)</CardDescription></CardHeader>
          <CardContent><ColumnChart title="Поступления по месяцам" data={money.months.map((x) => ({ label: monthLabel(x.m), value: x.paid, display: formatMoney(x.paid), hint: `выставлено ${formatMoney(x.invoiced)}` }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Воронка сейчас</CardTitle><CardDescription>Сделки в работе по этапам</CardDescription></CardHeader>
          <CardContent><BarList title="Воронка по этапам" data={money.funnel.map((x) => ({ label: x.name, value: x.sum, display: `${x.n} · ${formatMoney(x.sum)}` }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Доля выигранных сделок</CardTitle><CardDescription>Выиграно из закрытых за месяц, %</CardDescription></CardHeader>
          <CardContent><ColumnChart title="Доля выигранных" data={r.winrate.map((x) => ({ label: monthLabel(x.m), value: x.rate, display: x.rate === null ? "нет закрытых" : `${x.rate}%`, hint: `выиграно ${x.won}, проиграно ${x.lost}` }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Выполнено задач в этом месяце</CardTitle></CardHeader>
          <CardContent><BarList title="Задачи по сотрудникам" data={r.perUser.map((x) => ({ label: x.name, value: x.n, display: String(x.n) }))} /></CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Источники входящих в этом месяце</CardTitle></CardHeader>
          <CardContent><BarList title="Источники входящих" data={r.sources.map((x) => ({ label: SOURCE[x.source] ?? x.source, value: x.n, display: String(x.n) }))} /></CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle className="text-base">Давно не связывались</CardTitle><CardDescription>Активные клиенты без событий больше 30 дней</CardDescription></CardHeader>
        <CardContent className="grid gap-1">
          {r.dormant.length === 0 ? <p className="text-sm text-muted-foreground">Со всеми активными клиентами был контакт в последний месяц 👍</p> : r.dormant.map((c) => (
            <Link key={c.id} href={`/clients/${c.id}`} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-muted/60">
              <span className="min-w-0 flex-1 truncate font-medium">{c.name}</span>
              {c.owner ? <span className="hidden text-xs text-muted-foreground sm:inline">{c.owner}</span> : null}
              <span className="text-xs text-muted-foreground">{c.last ? formatAgo(c.last) : "—"}</span>
            </Link>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
