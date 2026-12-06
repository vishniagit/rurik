import Link from "next/link";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, billingDoc, calendarEvent, consultation, deal, payment, pipelineStage, task } from "@/db/schema";
import { ACTIVITY_LABELS, formatMoney, plural } from "@/lib/crm/constants";
import { formatAgo, formatDateTime, formatDue } from "@/lib/format";
import { IconCalendar, IconChats, IconDeals, IconDocuments, IconFinance, IconMail } from "@/components/icons/ryurik-icons";

/** What counts as «переговоры» with a client: notes, letters, meetings and messages. */
const TALK = ["note_added", "email_in", "email_out", "consultation", "telegram", "telegram_out", "event"];

type Doc = { id: string; title: string; createdAt: string; folderName: string | null };
type Thread = { id: string; subject: string; lastFrom: string | null; lastMessageAt: string };

/**
 * «Сейчас по клиенту»: the latest and the next — last contact, next step, last consultation results, open deals,
 * money, newest documents and letters. Documents and letters come in already filtered by the viewer's rights.
 */
export async function ClientSnapshot({ clientId, docs, threads }: { clientId: string; docs: Doc[]; threads: Thread[] }) {
  const now = new Date();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(now);
  const [[lastTalk], [nextConsult], [nextTask], [nextEvent], [lastConsult], openDeals, [money], [lastPay]] = await Promise.all([
    db.select({ type: activity.type, summary: activity.summary, at: activity.createdAt }).from(activity)
      // A consultation counts once it was held — not when it was booked, moved or cancelled.
      .where(and(eq(activity.clientId, clientId), inArray(activity.type, TALK), sql`not (${activity.type} = 'consultation' and ${activity.summary} not like 'Проведена%')`))
      .orderBy(desc(activity.createdAt)).limit(1),
    db.select({ id: consultation.id, topic: consultation.topic, at: consultation.startAt }).from(consultation)
      .where(and(eq(consultation.clientId, clientId), eq(consultation.status, "planned"), gte(consultation.startAt, now))).orderBy(asc(consultation.startAt)).limit(1),
    db.select({ id: task.id, title: task.title, dueAt: task.dueAt, dueHasTime: task.dueHasTime }).from(task)
      .where(and(eq(task.clientId, clientId), eq(task.status, "open"))).orderBy(sql`${task.dueAt} asc nulls last`).limit(1),
    db.select({ title: calendarEvent.title, at: calendarEvent.startAt }).from(calendarEvent)
      .where(and(eq(calendarEvent.clientId, clientId), gte(calendarEvent.startAt, now))).orderBy(asc(calendarEvent.startAt)).limit(1),
    db.select({ id: consultation.id, topic: consultation.topic, at: consultation.startAt, summary: consultation.summary, nextSteps: consultation.nextSteps }).from(consultation)
      .where(and(eq(consultation.clientId, clientId), eq(consultation.status, "done"))).orderBy(desc(consultation.startAt)).limit(1),
    db.select({ id: deal.id, title: deal.title, amount: deal.amount, stage: pipelineStage.name }).from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt), eq(pipelineStage.kind, "open"))).orderBy(desc(deal.updatedAt)).limit(3),
    db.select({
      unpaid: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}), 0)`,
      overdue: sql<number>`count(*) filter (where ${billingDoc.dueDate} < ${today})::int`,
    }).from(billingDoc).where(and(eq(billingDoc.clientId, clientId), eq(billingDoc.kind, "invoice"), inArray(billingDoc.status, ["sent", "partial"]), isNull(billingDoc.deletedAt))),
    db.select({ amount: payment.amount, date: payment.date }).from(payment).where(eq(payment.clientId, clientId)).orderBy(desc(payment.date)).limit(1),
  ]);

  // The nearest of: planned consultation, calendar event, open task with a date.
  const candidates = [
    nextConsult ? { at: nextConsult.at, text: `Консультация «${nextConsult.topic}»`, href: `/consultations/${nextConsult.id}`, when: formatDateTime(nextConsult.at) } : null,
    nextEvent ? { at: nextEvent.at, text: nextEvent.title, href: "/calendar?view=agenda", when: formatDateTime(nextEvent.at) } : null,
    nextTask?.dueAt ? { at: nextTask.dueAt, text: `Задача: ${nextTask.title}`, href: "/tasks?view=board", when: formatDue(nextTask.dueAt, nextTask.dueHasTime).label } : null,
  ].filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => +a.at - +b.at);
  const next = candidates[0] ?? (nextTask ? { text: `Задача: ${nextTask.title}`, href: "/tasks?view=nodate", when: "без срока" } : null);
  const overdueTask = nextTask?.dueAt && nextTask.dueAt < now && !nextTask.dueHasTime ? formatDue(nextTask.dueAt, false) : null;
  const unpaid = Number(money?.unpaid ?? 0);
  const dealsSum = openDeals.reduce((a, d) => a + Number(d.amount ?? 0), 0);

  return (
    <section aria-label="Сейчас по клиенту" data-testid="client-snapshot" className="grid gap-px overflow-hidden rounded-xl bg-border shadow-[var(--shadow-hairline)] sm:grid-cols-2 xl:grid-cols-3">
      <Cell icon={IconChats} title="Последний контакт">
        {lastTalk ? (
          <>
            <p className="line-clamp-2 text-sm"><span className="text-muted-foreground">{ACTIVITY_LABELS[lastTalk.type] ?? "Событие"}:</span> {lastTalk.summary}</p>
            <p className="text-xs text-muted-foreground">{formatAgo(lastTalk.at)}</p>
          </>
        ) : <Empty>Контактов пока не было</Empty>}
      </Cell>
      <Cell icon={IconCalendar} title="Следующий шаг">
        {next ? (
          <>
            <Link href={next.href} className="line-clamp-2 text-sm font-medium hover:underline">{next.text}</Link>
            <p className={overdueTask?.overdue && candidates[0]?.text.startsWith("Задача") ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{next.when}</p>
          </>
        ) : <Empty>Ничего не запланировано — поставьте задачу или запишите на консультацию</Empty>}
      </Cell>
      <Cell icon={IconChats} title="Итоги последней консультации">
        {lastConsult ? (
          <>
            <Link href={`/consultations/${lastConsult.id}`} className="line-clamp-1 text-sm font-medium hover:underline">{lastConsult.topic}</Link>
            {lastConsult.summary ? <p className="line-clamp-2 text-sm text-muted-foreground">{lastConsult.summary}</p> : null}
            {lastConsult.nextSteps ? <p className="line-clamp-1 text-xs"><span className="text-muted-foreground">Дальше:</span> {lastConsult.nextSteps}</p> : null}
            <p className="text-xs text-muted-foreground">{formatDateTime(lastConsult.at)}</p>
          </>
        ) : <Empty>Проведённых консультаций нет</Empty>}
      </Cell>
      <Cell icon={IconDeals} title={openDeals.length ? `Сделки в работе · ${formatMoney(dealsSum)}` : "Сделки в работе"}>
        {openDeals.length ? openDeals.map((d) => (
          <Link key={d.id} href={`/deals/${d.id}`} className="flex min-w-0 items-baseline gap-2 text-sm hover:underline">
            <span className="truncate">{d.title}</span><span className="ml-auto shrink-0 text-xs text-muted-foreground">{d.stage}</span>
          </Link>
        )) : <Empty>Открытых сделок нет</Empty>}
      </Cell>
      <Cell icon={IconFinance} title="Деньги">
        {unpaid ? (
          <p className="text-sm">Ждём оплату <b className="tabular">{formatMoney(unpaid)}</b>{money?.overdue ? <span className="text-destructive"> · просрочено {money.overdue} {plural(money.overdue, "счёт", "счёта", "счетов")}</span> : null}</p>
        ) : <p className="text-sm text-muted-foreground">Долгов нет</p>}
        <p className="text-xs text-muted-foreground">{lastPay ? `Последняя оплата ${formatMoney(lastPay.amount)} · ${lastPay.date.split("-").reverse().join(".")}` : "Оплат ещё не было"}</p>
      </Cell>
      <Cell icon={IconDocuments} title="Последние документы и письма">
        {docs.length || threads.length ? (
          <>
            {docs.slice(0, 2).map((d) => (
              <Link key={d.id} href={`/documents/${d.id}`} className="flex min-w-0 items-center gap-1.5 text-sm hover:underline">
                <IconDocuments className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{d.title}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatAgo(d.createdAt)}</span>
              </Link>
            ))}
            {threads.slice(0, 2).map((t) => (
              <Link key={t.id} href={`/mail/${t.id}`} className="flex min-w-0 items-center gap-1.5 text-sm hover:underline">
                <IconMail className="size-3.5 shrink-0 text-muted-foreground" /><span className="truncate">{t.subject || "(без темы)"}</span>
                <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatAgo(t.lastMessageAt)}</span>
              </Link>
            ))}
          </>
        ) : <Empty>Документов и писем пока нет</Empty>}
      </Cell>
    </section>
  );
}

function Cell({ icon: Icon, title, children }: { icon: React.ElementType; title: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-1.5 bg-card px-4 py-3">
      <h3 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Icon className="size-4 shrink-0" />{title}</h3>
      {children}
    </div>
  );
}

const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

