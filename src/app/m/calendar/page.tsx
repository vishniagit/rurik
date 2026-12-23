import { LEADER_FOCUS } from "../mode";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { calendarSync } from "@/db/schema";
import { SyncStatus } from "../tools";
import { z } from "zod";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { listCalendar } from "@/server/calendar/queries";
import { addDays, dayEnd, dayKey, dayStart, dayTitle, dueLabel, weekStart } from "../dates";
import { EventRow } from "../event-row";
import { toMEvent } from "../events-data";
import { Card, Empty, Group, Row, Rows, Screen } from "../ui";

export const metadata: Metadata = { title: "Календарь" };

/** A week strip and the chosen day: meetings and consultations (mine or the team's) and tasks due that day. */
export default async function CalendarPage({ searchParams }: PageProps<"/m/calendar">) {
  if (LEADER_FOCUS) redirect("/m");
  const me = await requireUser();
  const [sync]=await db.select({last:calendarSync.lastSyncAt,error:calendarSync.lastError,enabled:calendarSync.enabled,url:calendarSync.calendarUrl})
    .from(calendarSync).where(eq(calendarSync.userId,me.id));
  const sp = await searchParams;
  const today = dayKey(new Date());
  const d = typeof sp.d === "string" && z.iso.date().safeParse(sp.d).success ? sp.d : today;
  const who = sp.who === "all" ? "all" : "me";
  const ws = weekStart(d);
  const days = Array.from({ length: 7 }, (_, i) => addDays(ws, i));
  const week = await listCalendar(dayStart(ws), dayEnd(days[6]), who, me.id);
  const busy = new Set<string>();
  for (const { e } of week.events) for (let k = dayKey(e.startAt); k <= dayKey(new Date(+e.endAt - 1)) && k <= days[6]; k = addDays(k, 1)) busy.add(k);
  for (const { t } of week.tasks) if (t.dueAt) busy.add(dayKey(t.dueAt));
  const events = week.events.filter(({ e }) => dayKey(e.startAt) <= d && dayKey(new Date(+e.endAt - 1)) >= d)
    .sort((a, b) => Number(b.e.allDay) - Number(a.e.allDay) || +a.e.startAt - +b.e.startAt);
  const tasks = week.tasks.filter(({ t }) => t.dueAt && dayKey(t.dueAt) === d);
  const q = (patch: { d?: string; who?: string }) => {
    const p = new URLSearchParams();
    const nd = patch.d ?? d, nw = patch.who ?? who;
    if (nd !== today) p.set("d", nd);
    if (nw !== "me") p.set("who", nw);
    return `/m/calendar${p.size ? `?${p}` : ""}`;
  };
  return (
    <Screen title="Календарь" top={<>
      <Link href={q({ d: addDays(ws, -7) })} aria-label="Прошлая неделя" className="dm-sheet-close"><ChevronLeft className="size-5" /></Link>
      <Link href={q({ d: today })}>Сегодня</Link>
      <Link href={q({ d: addDays(ws, 7) })} aria-label="Следующая неделя" className="dm-sheet-close"><ChevronRight className="size-5" /></Link>
    </>}>
      <nav className="dm-seg" aria-label="Чей календарь">
        <Link href={q({ who: "me" })} aria-current={who === "me" ? "page" : undefined}>Мой</Link>
        <Link href={q({ who: "all" })} aria-current={who === "all" ? "page" : undefined}>Команда</Link>
      </nav>
      <nav className="dm-week" aria-label="Дни недели">
        {days.map((k) => (
          <Link key={k} href={q({ d: k })} className="dm-day" aria-current={k === d ? "date" : undefined} data-today={k === today ? "" : undefined}>
            <span>{dayTitle(k, { weekday: "short" })}</span><b>{dayTitle(k, { day: "numeric" })}</b><i data-none={busy.has(k) ? undefined : ""} />
            <em className="sr-only">{dayTitle(k, { day: "numeric", month: "long" }).replace(/^\d+\s*/, "")}{busy.has(k) ? ", есть дела" : ""}</em>
          </Link>
        ))}
      </nav>
      {sync?.enabled && sync.url ? <SyncStatus last={sync.last?.toLocaleString("ru-RU",{timeZone:"Europe/Moscow",dateStyle:"short",timeStyle:"short"})??""} error={sync.error}/> :
        <div className="dm-inlinebar dm-sync"><span>Внешний календарь</span><Link href="/settings">Подключить CalDAV</Link></div>}
      <Group label={dayTitle(d)}>
        <Card>
          {events.length ? (
            <Rows inset>
              {events.map(({ e, clientName }) => <EventRow key={e.id} e={toMEvent(e, clientName)} canEdit />)}
            </Rows>
          ) : <Empty>{d === today ? "Сегодня встреч нет." : "Встреч нет."} Добавить — кнопка «+» → «Встреча».</Empty>}
        </Card>
      </Group>
      {tasks.length ? (
        <Group label="Задачи на этот день" count={tasks.length}>
          <Card>
            <Rows>
              {tasks.map(({ t, clientName, assigneeName }) => (
                <Row key={t.id} title={t.title} sub={[who === "all" ? assigneeName : null, clientName].filter(Boolean).join(" · ")}
                  meta={dueLabel(t.dueAt, t.dueHasTime, today).text} metaTone={dueLabel(t.dueAt, t.dueHasTime, today).overdue ? "danger" : undefined}
                  href={t.clientId ? `/m/clients/${t.clientId}` : "/m/tasks"} />
              ))}
            </Rows>
          </Card>
        </Group>
      ) : null}
    </Screen>
  );
}
