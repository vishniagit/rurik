import Link from "next/link";
import { ACTIVITY_LABELS, formatMoney, plural } from "@/lib/crm/constants";
import { formatAgo, formatDateTime } from "@/lib/format";
import { IconCalendar, IconChats, IconDeals, IconDocuments, IconFinance, IconMail } from "@/components/icons/ryurik-icons";
import { clientSnapshot } from "@/server/client-snapshot";

type Doc = { id: string; title: string; createdAt: string; folderName: string | null };
type Thread = { id: string; subject: string; lastFrom: string | null; lastMessageAt: string };

/**
 * «Сейчас по клиенту»: the latest and the next — last contact, next step, last consultation results, open deals,
 * money, newest documents and letters. Documents and letters come in already filtered by the viewer's rights.
 */
export async function ClientSnapshot({ clientId, viewerId, docs, threads }: { clientId: string; viewerId: string; docs: Doc[]; threads: Thread[] }) {
  const { lastTalk, next, overdueTask, lastConsult, openDeals, dealsSum, unpaid, overdueInvoices, lastPay, nextIsTask } = await clientSnapshot(clientId, viewerId);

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
            <p className={overdueTask?.overdue && nextIsTask ? "text-xs font-medium text-destructive" : "text-xs text-muted-foreground"}>{next.when}</p>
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
          <p className="text-sm">Ждём оплату <b className="tabular">{formatMoney(unpaid)}</b>{overdueInvoices ? <span className="text-destructive"> · просрочено {overdueInvoices} {plural(overdueInvoices, "счёт", "счёта", "счетов")}</span> : null}</p>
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

