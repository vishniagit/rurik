import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Banknote, CalendarDays, CircleCheck, FileSignature, Inbox, Mail, MessagesSquare, TrendingUp, Users, Wallet } from "lucide-react";
import { billingSummary } from "@/server/billing/queries";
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

function Tile({ href, icon: Icon, label, value, hint, bad }: { href: string; icon: React.ElementType; label: string; value: React.ReactNode; hint: string; bad?: boolean }) {
  return (
    <Link href={href} className="rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md">
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><Icon className="size-4" />{label}</div>
      <div className="mt-2 text-2xl font-semibold tracking-tight tabular">{value}</div>
      <div className={bad ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{hint}</div>
    </Link>
  );
}

export default async function DashboardPage() {
  const me = await requireUser();
  const scope = await ownerScope(me);
  const [d, counts, finance, contracts] = await Promise.all([dashboardData(me.id), navCounts(me.id, me.role), billingSummary(scope), listContracts("expiring")]);
  const open = d.pipeline.filter((s) => s.kind === "open");
  const openSum = open.reduce((a, s) => a + Number(s.sum), 0);
  const maxSum = Math.max(1, ...open.map((s) => Number(s.sum)));
  const today = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long", day: "numeric", month: "long" }).format(new Date());

  const tiles = [
    { href: "/inbox", icon: Inbox, label: "Разобрать", value: counts["/inbox"], hint: "во «Входящих»" },
    { href: "/mail", icon: Mail, label: "Непрочитанные", value: counts["/mail"], hint: "письма" },
    { href: "/tasks", icon: CircleCheck, label: "Задачи на сегодня", value: counts["/tasks"], hint: d.overdue ? `из них просрочено ${d.overdue}` : "без просрочек" },
    { href: "/deals", icon: TrendingUp, label: "Выиграно в месяце", value: formatMoney(d.won?.sum ?? 0), hint: `${d.won?.n ?? 0} ${plural(d.won?.n ?? 0, "сделка", "сделки", "сделок")}` },
    { href: "/clients?sort=created", icon: Users, label: "Новые клиенты", value: d.newClients, hint: "в этом месяце" },
  ];

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
      <div>
        <h1 className="sr-only">Сводка</h1>
        <p className="text-xl font-semibold tracking-tight sm:text-2xl">{greeting()}, {me.name.split(" ")[0]}</p>
        <p className="mt-1 text-sm text-muted-foreground first-letter:uppercase">{today}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="group rounded-2xl border bg-card p-4 transition-shadow hover:shadow-md">
            <div className="flex items-center gap-2 text-xs text-muted-foreground"><t.icon className="size-4" />{t.label}</div>
            <div className="mt-2 text-2xl font-semibold tracking-tight tabular">{t.value}</div>
            <div className="text-xs text-muted-foreground">{t.hint}</div>
          </Link>
        ))}
      </div>
      {finance.unpaid || finance.paidThisMonth || contracts.length || counts["/chats"] ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Tile href="/billing?state=unpaid&kind=invoice" icon={Wallet} label="Ждём оплату" value={formatMoney(finance.unpaid)} hint={finance.overdue ? `просрочено ${formatMoney(finance.overdue)}` : "без просрочек"} bad={!!finance.overdue} />
          <Tile href="/billing/payments" icon={Banknote} label="Поступило в месяце" value={formatMoney(finance.paidThisMonth)} hint="по оплатам" />
          <Tile href="/documents/contracts?f=expiring" icon={FileSignature} label="Договоры истекают" value={contracts.length} hint="в ближайшие 30 дней" bad={contracts.length > 0} />
          <Tile href="/chats" icon={MessagesSquare} label="Клиенты в чатах" value={counts["/chats"] ?? 0} hint="ждут ответа" />
        </div>
      ) : null}
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-base">Мои дела на сегодня</CardTitle>
            <Link href="/tasks" className="inline-flex items-center gap-1 text-sm text-primary hover:underline">Все задачи<ArrowRight className="size-4" /></Link></CardHeader>
          <CardContent className="grid gap-1">
            {d.myTasks.length === 0 ? <p className="py-4 text-sm text-muted-foreground">На сегодня задач нет 🎉</p> : d.myTasks.map(({ t, clientName }) => {
              const due = t.dueAt ? formatDue(t.dueAt, t.dueHasTime) : null;
              return (
                <Link key={t.id} href={t.clientId ? `/clients/${t.clientId}` : "/tasks"} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/60">
                  <CircleCheck className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm">{t.title}</span>
                  {clientName ? <span className="hidden max-w-40 truncate text-xs text-muted-foreground sm:inline">{clientName}</span> : null}
                  {due ? <span className={due.overdue ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{due.label}</span> : null}
                </Link>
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
    </div>
  );
}
