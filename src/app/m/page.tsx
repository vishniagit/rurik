import { redirect } from "next/navigation";
import { sql, and, eq, desc, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { inboxItem, note, client } from "@/db/schema";
import { visibleAccountIds } from "@/server/mail/access";
import { visibleInboxWhere } from "@/server/inbox/queries";
import { Brief } from "./tools";
import type { Metadata } from "next";
import Link from "next/link";
import { Capture } from "./capture";
import { AlarmClock, CalendarClock, CheckCheck, CircleCheckBig, Inbox, Plus, Users, Wallet } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { requireUser } from "@/lib/auth/session";
import { formatMoney, plural } from "@/lib/crm/constants";
import { billingSummary } from "@/server/billing/queries";
import { listCalendar } from "@/server/calendar/queries";
import { dashboardData, navCounts } from "@/server/dashboard";
import { ownerScope } from "@/server/scope";
import { dayEnd, dayKey, dayStart, dayTitle, dueBucket, hm } from "./dates";
import { EventRow } from "./event-row";
import { toMEvent } from "./events-data";
import { TaskRow } from "./task-row";
import { byImportance, leaderTasks, toMTask, toReview } from "./tasks-data";
import { Card, Empty, Group, Row, Rows, Screen, type Tone } from "./ui";

import { LEADER_FOCUS } from "./mode";
import { DayWorkspace } from "../(app)/day/workspace";
import { ProjectReview } from "./director/project-review";

export const metadata: Metadata = { title: LEADER_FOCUS ? "Мой день" : "Сегодня" };

function greeting() {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Moscow", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  return h < 5 ? "Доброй ночи" : h < 12 ? "Доброе утро" : h < 18 ? "Добрый день" : "Добрый вечер";
}

/** «Сегодня»: at most three things that need the leader now (each with its reason), then the day. */
export default async function TodayPage() {
  const me = await requireUser();
  if (me.role !== "admin") redirect("/dashboard");
  if (me.directorViewer) return <ProjectReview />;
  if (LEADER_FOCUS) return <main className="dm-day-workspace" id="main"><DayWorkspace leader /></main>;
  const scope = await ownerScope(me);
  const today = dayKey(new Date());
  const now = new Date();
  const promises = async () => db.select({id:inboxItem.id,title:inboxItem.title,from:inboxItem.fromLabel})
    .from(inboxItem).where(and(visibleInboxWhere(await visibleAccountIds(me)), eq(inboxItem.status,"suggested"),
      inArray(inboxItem.source,["email","telegram","manual"]),
      sql`jsonb_path_exists(${inboxItem.ai}, '$.actions[*] ? (@.type == "task" || @.type == "event")')`))
    .orderBy(desc(inboxItem.createdAt)).limit(4);
  const [mine, delegated, review, day, money, counts, d, suggested, recent, pendingFiles] = await Promise.all([
    leaderTasks(me.id, "mine"), leaderTasks(me.id, "delegated"), toReview(me.id), listCalendar(dayStart(today), dayEnd(today), "me", me.id),
    billingSummary(scope), navCounts(me.id, me.role), dashboardData(me.id, scope),promises(),
    db.select({id: note.id, clientId:client.id, name:client.name, text:sql<string>`left(${note.body},160)`, at:note.createdAt})
      .from(note).innerJoin(client,eq(note.clientId,client.id)).where(isNull(client.deletedAt))
      .orderBy(desc(note.createdAt)).limit(3),
    db.execute<{n:number}>(sql`
      select count(*)::int as n from (
        select d.id from document d left join client c on c.id=d.client_id
        where d.deleted_at is null and c.deleted_at is null and d.filing->>'stage'='review'
          and not exists(select 1 from billing_doc b where b.document_id=d.id and b.deleted_at is null and b.client_id=d.client_id)
        union all
        select b.id from billing_doc b join client c on c.id=b.client_id
        where b.deleted_at is null and c.deleted_at is null and b.filing->>'stage'='review'
      ) pending`),
  ]);
  const myToday = mine.filter((r) => ["overdue", "today"].includes(dueBucket(r.task.dueAt, today, r.task.dueHasTime, now))).sort(byImportance);
  const myOverdue = myToday.filter((r) => dueBucket(r.task.dueAt, today, r.task.dueHasTime, now) === "overdue");
  const delegatedOverdue = delegated.filter((r) => dueBucket(r.task.dueAt, today, r.task.dueHasTime, now) === "overdue");
  const meetings = day.events.filter(({ e }) => !e.allDay || dayKey(e.startAt) <= today);
  const next = meetings.find(({ e }) => !e.allDay && e.endAt > now);

  // Deterministic priorities, like DocumentMD's «Главное»: the first three that apply.
  const priorities: { title: string; reason: string; href: string; tone: Tone; icon: React.ReactNode }[] = [];
  const documentsWaiting=pendingFiles[0]?.n??0;
  if(documentsWaiting) priorities.push({title:`Документов на согласовании — ${documentsWaiting}`,reason:"Проверить и согласовать или вернуть с комментарием",href:"/m/documents?view=review",tone:"accent",icon:<CheckCheck/>});
  if (next) {
    const mins = Math.round((+next.e.startAt - +now) / 60_000);
    priorities.push({ title: next.e.title, reason: mins > 0 ? (mins < 90 ? `Встреча через ${mins} мин` : `Встреча в ${hm(next.e.startAt)}`) : "Встреча идёт сейчас", href: "/m/calendar", tone: "accent", icon: <CalendarClock /> });
  }
  if (review.length) priorities.push({ title: `Проверить выполненные поручения: ${review.length}`, reason: review.slice(0, 2).map((r) => r.assigneeName).filter(Boolean).join(", "), href: "/m/tasks?seg=delegated", tone: "accent", icon: <CheckCheck /> });
  if (myOverdue.length) priorities.push({ title: myOverdue[0].task.title, reason: myOverdue.length > 1 ? `Просрочено, и ещё ${myOverdue.length - 1} ${plural(myOverdue.length - 1, "задача", "задачи", "задач")}` : "Просроченная задача", href: "/m/tasks", tone: "danger", icon: <AlarmClock /> });
  if (money.overdue > 0) priorities.push({ title: `Просрочена оплата: ${formatMoney(money.overdue)}`, reason: `${money.overdueCount} ${plural(money.overdueCount, "счёт", "счёта", "счетов")} — напомните клиентам`, href: "/billing?state=overdue&kind=invoice", tone: "warning", icon: <Wallet /> });
  if (delegatedOverdue.length) priorities.push({ title: `Поручения просрочены: ${delegatedOverdue.length}`, reason: delegatedOverdue.slice(0, 2).map((r) => r.assigneeName).filter(Boolean).join(", "), href: "/m/tasks?seg=delegated", tone: "danger", icon: <AlarmClock /> });
  if ((counts["/inbox"] ?? 0) > 0) priorities.push({ title: `Разобрать входящие: ${counts["/inbox"]}`, reason: "Новые письма и сообщения", href: "/inbox", tone: "accent", icon: <Inbox /> });

  const overdueIds=new Set(delegatedOverdue.map(r=>r.task.id));
  const late=myOverdue.length+delegatedOverdue.length;
  const waiting=delegated.filter(r=>!r.task.ackAt && r.task.reviewBy===me.id).length;
  const moved=delegated.filter(r=>r.task.postponements.length>0).length;
  return (
    <Screen eyebrow={dayTitle(today)} title={`${greeting()}, ${me.name.split(" ")[0]}`} top={<>
      <Link aria-label="Полная версия" className="dm-brand" href="/dashboard">
        <LogoMark className="size-7" /> <span>Полная версия</span>
      </Link>
      <Link href="/inbox" className="dm-inbox">
        <Inbox size={17} aria-hidden /> Входящие <span className="dm-count">{counts["/inbox"] ?? 0}</span>
      </Link>
    </>}>
      <nav className="dm-dashboard-counts" aria-label="Задачи и сроки">
        <Link href="/m/tasks"><CircleCheckBig aria-hidden /><span>Мои дела</span><b>{myToday.length}</b></Link>
        <Link href="/m/tasks?seg=delegated"><Users aria-hidden /><span>Поручения</span><b>{delegated.length}</b></Link>
        <Link href={myOverdue.length || !late ? "/m/tasks" : "/m/tasks?seg=delegated"} data-alert={late > 0}>
          <AlarmClock aria-hidden /><span>Просрочено</span><b>{late}</b>
        </Link>
      </nav>
      <Link href="/day" className="dm-voice" style={{ justifyContent:"center", minHeight:44 }}><CalendarClock size={17} />Мой день · Обсудить план голосом или в чате</Link>
      <Capture recent={recent.map(r=>({...r,at:r.at.toISOString()}))}/>
      <div className="dm-board">
      <Group label="Мои дела" count={myToday.length} action={{ href: "/m/tasks", label: "Все" }}>
        <Card>
          {myToday.length ? <Rows>{myToday.slice(0, 8).map((r) => <TaskRow key={r.task.id} t={toMTask(r, today, false, me.id)} canEdit />)}</Rows> : (
            <Empty>На сегодня дел нет. <Link href="/m?add=task"><Plus aria-hidden size={15} />Создать задачу</Link></Empty>
          )}
        </Card>
      </Group>

      <Group label="Главное">
        <Card>
          {priorities.length ? (
            <Rows inset>
              {priorities.sort((a,b)=>Number(b.tone==="danger")-Number(a.tone==="danger")).slice(0, 3).map((p) => <Row key={p.href+p.title} title={p.title} sub={p.reason} href={p.href} lead={p.icon} leadTone={p.tone} chevron wrap />)}
            </Rows>
          ) : <Empty>Срочных дел нет.</Empty>}
          <Brief />
        </Card>
      </Group>

      <Group label="Встречи сегодня" count={meetings.length} action={{ href: "/m/calendar", label: "Календарь" }}>
        <Card>
          {meetings.length ? (
            <Rows inset>
              {meetings.map(({ e, clientName }) => <EventRow key={e.id} e={toMEvent(e, clientName)} canEdit accent={next?.e.id === e.id} />)}
            </Rows>
          ) : <Empty>Встреч сегодня нет. <Link href="/m?add=event"><Plus aria-hidden size={15} />Назначить встречу</Link></Empty>}
        </Card>
      </Group>

      <Group label="Я поручил" count={delegated.length} action={{ href: "/m/tasks?seg=delegated", label: "Все" }}>
        <Card>
          {delegated.length ? (
            <Rows>{[...delegatedOverdue, ...delegated.filter((r) => !overdueIds.has(r.task.id))].slice(0, 5).map((r) => <TaskRow key={r.task.id} t={toMTask(r, today, true, me.id)} canEdit />)}</Rows>
          ) : <Empty>Открытых поручений нет. <Link href="/m?add=task"><Plus aria-hidden size={15} />Поручить задачу</Link></Empty>}
        </Card>
      </Group>

      {suggested.length?<Group label="Договорённости на проверку" action={{href:"/inbox",label:"Входящие"}}>
        <Card><Rows>{suggested.map(item=><Row key={item.id} title={item.title} sub={item.from} href={`/inbox/${item.id}`} chevron/>)}</Rows></Card>
      </Group>:null}
      <Group label="Контроль исполнения" action={{href:"/reports",label:"Отчёты"}}>
        <Card><div className="dm-stats">
          <Link href="/m/tasks?seg=delegated"><b>{waiting}</b>Не приняли</Link>
          <Link href="/m/tasks?seg=delegated"><b>{moved}</b>Перенесли</Link>
          <Link href="/m/tasks?seg=delegated"><b>{review.length}</b>Проверить</Link>
        </div></Card>
      </Group>
      <Group label="Документы">
        <Card><Rows>
          <Row href="/m/documents?view=review" title="На согласовании" meta={String(documentsWaiting)} sub="Документы, переданные руководителю" chevron />
          <Row href="/m/documents" title="Все документы" sub="Входящие, папки контрагентов и оплаты" chevron />
        </Rows></Card>
      </Group>
      <Group label="Деньги и клиенты">
        <Card>
          <div className="dm-figures">
            <Link className="dm-figure" href="/billing?state=unpaid&kind=invoice"><b>{formatMoney(money.unpaid)}</b><span>ждём оплату</span></Link>
            <Link className="dm-figure" href="/billing?state=overdue&kind=invoice" data-tone={money.overdue ? "danger" : undefined}><b>{formatMoney(money.overdue)}</b><span>просрочено</span></Link>
            <Link className="dm-figure" href="/billing/payments"><b>{formatMoney(money.paidThisMonth)}</b><span>поступило в месяце</span></Link>
            <Link className="dm-figure" href="/m/clients"><b>{d.newClients}</b><span>{plural(d.newClients, "новый клиент", "новых клиента", "новых клиентов")} в месяце</span></Link>
          </div>
        </Card>
      </Group>
      </div>
    </Screen>
  );
}
