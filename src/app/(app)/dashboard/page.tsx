import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, CalendarDays } from "lucide-react";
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
import { formatAgo, formatDue } from "@/lib/format";
import { dashboardData, navCounts } from "@/server/dashboard";

export const metadata: Metadata = { title: "Сводка" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "numeric", hour12: false }).format(new Date()));
  return h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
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
  const today = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const tiles: Stat[] = [
    { href: "/inbox", icon: IconInbox, label: "Разобрать", value: <CountUp value={counts["/inbox"] ?? 0} />, hint: "во «Входящих»" },
    { href: "/mail", icon: IconMail, label: "Непрочитанные", value: <CountUp value={counts["/mail"] ?? 0} />, hint: "письма" },
    { href: "/tasks", icon: IconTasks, label: "Задачи на сегодня", value: <CountUp value={counts["/tasks"] ?? 0} />, hint: d.overdue ? `из них просрочено ${d.overdue}` : "без просрочек", tone: d.overdue ? "bad" : undefined },
    { href: "/deals", icon: IconDeals, label: "Выиграно в месяце", value: <CountUp value={Number(d.won?.sum ?? 0)} money />, hint: `${d.won?.n ?? 0} ${plural(d.won?.n ?? 0, "сделка", "сделки", "сделок")}` },
    { href: "/clients?sort=created", icon: IconClients, label: "Новые клиенты", value: <CountUp value={d.newClients} />, hint: "в этом месяце" },
  ];
  const money: Stat[] = [
    { href: "/billing?state=unpaid&kind=invoice", icon: IconFinance, label: "Ждём оплату", value: <CountUp value={Number(finance.unpaid)} money />, hint: finance.overdue ? `просрочено ${formatMoney(finance.overdue)}` : "без просрочек", tone: finance.overdue ? "bad" : undefined },
    { href: "/billing/payments", icon: IconReports, label: "Поступило в месяце", value: <CountUp value={Number(finance.paidThisMonth)} money />, hint: "по оплатам" },
    { href: "/documents/contracts?f=expiring", icon: IconDocuments, label: "Договоры истекают", value: <CountUp value={contracts.length} />, hint: "в ближайшие 30 дней", tone: contracts.length ? "bad" : undefined },
    { href: "/chats", icon: IconChats, label: "Клиенты в чатах", value: <CountUp value={counts["/chats"] ?? 0} />, hint: "ждут ответа" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="sr-only">Сводка</h1>
          <p className="text-xs font-medium text-muted-foreground first-letter:uppercase">{today}</p>
          <p className="mt-0.5 text-xl font-semibold tracking-tight">{greeting()}, {me.name.split(" ")[0]}</p>
        </div>
      </div>
      {showLaunch ? <LaunchChecklist items={launch!.items} /> : null}
      <section aria-label="Показатели" className="grid gap-3">
        <StatStrip items={tiles} />
        {finance.unpaid || finance.paidThisMonth || contracts.length || counts["/chats"] ? <StatStrip items={money} className="max-lg:hidden" /> : null}
      </section>
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Мои дела на сегодня</CardTitle>
            <Link href="/tasks" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Все задачи<ArrowRight className="size-4" /></Link></CardHeader>
          <CardContent className="ry-stagger grid grid-cols-1 gap-0.5">
            {d.myTasks.length === 0 ? <p className="py-4 text-sm text-muted-foreground">На сегодня задач нет 🎉</p> : d.myTasks.map(({ t, clientName }) => {
              const due = t.dueAt ? formatDue(t.dueAt, t.dueHasTime) : null;
              return (
                <TaskRow key={t.id} id={t.id} title={t.title} href={t.clientId ? `/clients/${t.clientId}` : "/tasks"} clientName={clientName} due={due} canEdit={me.role !== "observer"} />
              );
            })}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Ближайшие встречи</CardTitle>
            <Link href="/calendar?view=agenda" className="text-sm text-primary hover:underline">Календарь</Link></CardHeader>
          <CardContent className="grid gap-2">
            {d.events.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Встреч на ближайшие дни нет</p> : d.events.map(({ e, clientName }) => (
              <div key={e.id} className="flex gap-3 text-sm">
                <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <div className="truncate font-medium">{e.title}</div>
                  <div className="text-xs text-muted-foreground">{formatDue(e.startAt, !e.allDay).label}{clientName ? ` · ${clientName}` : ""}</div>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Воронка</CardTitle>
            <span className="text-sm text-muted-foreground tabular">в работе {formatMoney(openSum)}</span></CardHeader>
          <CardContent className="grid gap-2.5">
            {open.map((s) => (
              <Link key={s.id} href="/deals" className="grid grid-cols-[9rem_1fr_auto] items-center gap-3 text-sm hover:opacity-80">
                <span className="flex min-w-0 items-center gap-2"><StageDot color={s.color} /><span className="truncate">{s.name}</span></span>
                <span className="h-2 overflow-hidden rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${(Number(s.sum) / maxSum) * 100}%` }} /></span>
                <span className="text-right text-xs text-muted-foreground tabular">{s.n} · {formatMoney(s.sum)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-base">Что происходит</CardTitle></CardHeader>
          <CardContent className="grid gap-2.5">
            {d.recent.length === 0 ? <p className="text-sm text-muted-foreground">Пока тихо</p> : d.recent.map(({ a, clientName, actorName }) => (
              <Link key={a.id} href={a.clientId ? `/clients/${a.clientId}` : "/inbox"} className="grid gap-0.5 text-sm hover:opacity-80">
                <span className="truncate"><span className="text-muted-foreground">{ACTIVITY_LABELS[a.type] ?? a.type}:</span> {a.summary}</span>
                <span className="truncate text-xs text-muted-foreground">{[clientName, actorName, formatAgo(a.createdAt)].filter(Boolean).join(" · ")}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </div>
      {finance.unpaid || finance.paidThisMonth || contracts.length || counts["/chats"] ? (
        <section aria-label="Деньги" className="lg:hidden"><StatStrip items={money} /></section>
      ) : null}
    </div>
  );
}
