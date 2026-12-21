import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays, CheckCheck, MessagesSquare, Plus, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AddTodayTask } from "./add-task";
import { billingSummary } from "@/server/billing/queries";
import { StatStrip, type Stat } from "@/components/app/stat-strip";
import { TaskRow } from "./task-row";
import { CountUp } from "@/components/app/count-up";
import { LaunchChecklist } from "./launch-checklist";
import { launchChecklist } from "@/server/onboarding";
import { IconChats, IconClients, IconDeals, IconDocuments, IconFinance, IconInbox, IconMail, IconReports, IconTasks } from "@/components/icons/ryurik-icons";
import { listContracts } from "@/server/documents/contracts";
import { ownerScope } from "@/server/scope";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StageDot } from "@/components/crm/badges";
import { requireUser } from "@/lib/auth/session";
import { ACTIVITY_LABELS, formatMoney, plural } from "@/lib/crm/constants";
import { formatAgo, formatDue, toDateInput } from "@/lib/format";
import { dashboardData, navCounts } from "@/server/dashboard";
import "./dashboard.css";

export const metadata: Metadata = { title: "Сводка" };

const timeZone = "Europe/Moscow";
function greeting(now: Date) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", hour12: false }).format(now));
  return h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
}

function CalendarDaysAhead({ now }: { now: Date }) {
  const weekday = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "short" });
  const number = new Intl.DateTimeFormat("ru-RU", { timeZone, day: "numeric" });
  const full = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "long", day: "numeric", month: "long" });
  return (
    <nav aria-label="Ближайшие семь дней" className="grid grid-cols-7 gap-1">
      {Array.from({ length: 7 }, (_, index) => {
        const day = new Date(now.getTime() + index * 86_400_000);
        const date = toDateInput(day);
        return (
          <Link key={date} href={`/calendar?view=day&date=${date}`} title={full.format(day)}
            aria-label={full.format(day)} aria-current={index === 0 ? "date" : undefined}
            className="flex flex-col items-center gap-1 rounded-xl py-2 text-sm font-semibold tabular hover:bg-muted aria-[current=date]:bg-primary aria-[current=date]:text-primary-foreground aria-[current=date]:hover:bg-primary">
            <span className="text-[0.6875rem] font-normal uppercase">{weekday.format(day)}</span>
            {number.format(day)}
          </Link>
        );
      })}
    </nav>
  );
}

export default async function DashboardPage() {
  const me = await requireUser();
  const scope = await ownerScope(me);
  const [d, counts, finance, contracts, launch] = await Promise.all([
    dashboardData(me.id, scope), navCounts(me.id, me.role), billingSummary(scope), listContracts("expiring"),
    me.role === "admin" ? launchChecklist(me) : Promise.resolve(null),
  ]);
  const showLaunch = !!launch && !launch.dismissed && launch.items.some((i) => !i.done);
  const open = d.pipeline.filter((s) => s.kind === "open");
  const openSum = open.reduce((a, s) => a + Number(s.sum), 0);
  const maxSum = Math.max(1, ...open.map((s) => Number(s.sum)));
  const now = new Date();
  const today = new Intl.DateTimeFormat("ru-RU", { timeZone, weekday: "long", day: "numeric", month: "long" }).format(now);
  const canEdit = me.role !== "observer";

  const tiles: Stat[] = [
    { href: "/tasks", icon: IconTasks, label: "Задачи на сегодня", value: <CountUp value={counts["/tasks"] ?? 0} />, hint: d.overdue ? `из них просрочено ${d.overdue}` : "без просрочек", tone: d.overdue ? "bad" : undefined },
    { href: "/inbox", icon: IconInbox, label: "Разобрать", value: <CountUp value={counts["/inbox"] ?? 0} />, hint: "во «Входящих»" },
    { href: "/mail", icon: IconMail, label: "Непрочитанные", value: <CountUp value={counts["/mail"] ?? 0} />, hint: "письма" },
    { href: "/clients?sort=created", icon: IconClients, label: "Новые клиенты", value: <CountUp value={d.newClients} />, hint: "в этом месяце" },
    { href: "/deals", icon: IconDeals, label: "Выиграно в месяце", value: <CountUp value={Number(d.won?.sum ?? 0)} money />, hint: `${d.won?.n ?? 0} ${plural(d.won?.n ?? 0, "сделка", "сделки", "сделок")}` },
  ];
  const money: Stat[] = [
    { href: "/billing?state=unpaid&kind=invoice", icon: IconFinance, label: "Ждём оплату", value: <CountUp value={Number(finance.unpaid)} money />, hint: finance.overdue ? `просрочено ${formatMoney(finance.overdue)}` : "без просрочек", tone: finance.overdue ? "bad" : undefined },
    { href: "/billing/payments", icon: IconReports, label: "Поступило в месяце", value: <CountUp value={Number(finance.paidThisMonth)} money />, hint: "по оплатам" },
    { href: "/documents/contracts?f=expiring", icon: IconDocuments, label: "Договоры истекают", value: <CountUp value={contracts.length} />, hint: "в ближайшие 30 дней", tone: contracts.length ? "bad" : undefined },
    { href: "/chats", icon: IconChats, label: "Клиенты в чатах", value: <CountUp value={counts["/chats"] ?? 0} />, hint: "ждут ответа" },
  ];

  return (
    <div className="ry-dashboard mx-auto flex w-full max-w-6xl flex-col gap-4 sm:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:py-1">
        <div className="min-w-0">
          <h1 className="sr-only">Сводка</h1>
          <p className="text-[0.8125rem] font-medium text-muted-foreground first-letter:uppercase">{today}</p>
          <p className="mt-1 text-[1.4rem] leading-tight font-semibold tracking-[-0.035em] [overflow-wrap:anywhere] sm:text-[1.75rem]">{greeting(now)}, {me.name.trim().split(/\s+/)[0]}</p>
        </div>
        {canEdit ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild size="lg" variant="outline"><Link href="/day"><MessagesSquare />Мой день</Link></Button>
            {me.role === "admin" ? <Button asChild size="lg" variant="outline"><Link href="/m"><Smartphone />Руководитель</Link></Button> : null}
            <Button asChild size="lg"><Link href="/tasks?new=1"><Plus />Новая задача</Link></Button>
          </div>
        ) : null}
      </div>
      <section aria-label="Показатели">
        <StatStrip items={tiles} className="ry-dashboard-metrics" />
      </section>
      <div className="ry-dashboard-grid">
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between"><CardTitle>Мои дела на сегодня</CardTitle>
            <Link href="/tasks?view=all" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-primary hover:underline">Все задачи<ArrowRight className="size-4" /></Link></CardHeader>
          <CardContent className="ry-stagger grid grid-cols-1 gap-0.5">
            {canEdit ? <AddTodayTask /> : null}
            {d.myTasks.length === 0 ? (
              <p className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground">
                <CheckCheck className="size-5 text-success" aria-hidden />На сегодня задач нет
              </p>
            ) : d.myTasks.map(({ t, clientName }) => {
              const due = t.dueAt ? formatDue(t.dueAt, t.dueHasTime) : null;
              return (
                <TaskRow key={t.id} id={t.id} title={t.title} href={t.clientId ? `/clients/${t.clientId}` : "/tasks"} clientName={clientName} due={due} canEdit={canEdit} />
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between"><CardTitle>Ближайшие встречи</CardTitle>
            <Link href="/calendar?view=agenda" className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-primary hover:underline">Календарь<ArrowRight className="size-4" /></Link></CardHeader>
          <CardContent className="grid grid-cols-1 gap-3">
            <CalendarDaysAhead now={now} />
            {d.events.length === 0 ? <p className="py-2 text-center text-sm text-muted-foreground">Встреч на ближайшие дни нет</p> : d.events.map(({ e, clientName }) => (
              <Link key={e.id} href={`/calendar?view=day&date=${toDateInput(e.startAt)}`} className="flex gap-3 border-t pt-3 text-sm hover:text-primary">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{e.title}</div>
                  <div className="text-xs text-muted-foreground">{formatDue(e.startAt, !e.allDay).label}{clientName ? ` · ${clientName}` : ""}</div>
                </div>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
      {finance.unpaid || finance.paidThisMonth || contracts.length || counts["/chats"] ? (
        <section aria-label="Деньги"><StatStrip items={money} /></section>
      ) : null}
      {showLaunch ? <LaunchChecklist items={launch!.items} /> : null}
      <div className="ry-dashboard-grid items-start">
        <Card>
          <CardHeader className="flex flex-wrap items-center justify-between"><CardTitle>Воронка</CardTitle>
            <span className="text-sm text-muted-foreground tabular">в работе {formatMoney(openSum)}</span></CardHeader>
          <CardContent className="grid gap-2.5">
            {open.map((s) => (
              <Link key={s.id} href="/deals" className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 text-sm hover:text-primary sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                <span className="flex min-w-0 items-center gap-2"><StageDot color={s.color} /><span className="truncate">{s.name}</span></span>
                <span className="h-2 overflow-hidden rounded-full bg-muted max-sm:order-last max-sm:col-span-full"><span className="block h-full rounded-full bg-primary" style={{ width: `${(Number(s.sum) / maxSum) * 100}%` }} /></span>
                <span className="text-right text-xs text-muted-foreground tabular">{s.n} · {formatMoney(s.sum)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Что происходит</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-1 gap-3">
            {d.recent.length === 0 ? <p className="text-sm leading-relaxed text-muted-foreground">Здесь появятся последние действия команды по клиентам и сделкам.</p> : d.recent.map(({ a, clientName, actorName }) => (
              <Link key={a.id} href={a.clientId ? `/clients/${a.clientId}` : "/inbox"} className="grid min-w-0 grid-cols-1 gap-0.5 border-l-2 border-primary/25 pl-3 text-sm hover:border-primary hover:text-primary">
                <span className="truncate"><span className="text-muted-foreground">{ACTIVITY_LABELS[a.type] ?? a.type}:</span> {a.summary}</span>
                <span className="truncate text-xs text-muted-foreground">{[clientName, actorName, formatAgo(a.createdAt)].filter(Boolean).join(" · ")}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
