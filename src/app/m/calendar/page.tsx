import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { listCalendar } from "@/server/calendar/queries";
import { addDays, dayEnd, dayKey, dayStart, dayTitle, dueLabel, hm, weekStart } from "../dates";
import { Card, Empty, Group, Row, Rows, Screen } from "../ui";

export const metadata: Metadata = { title: "Календарь" };

/** A week strip and the chosen day: meetings and consultations (mine or the team's) and tasks due that day. */
export default async function CalendarPage({ searchParams }: PageProps<"/m/calendar">) {
  const me = await requireUser();
  const sp = await searchParams;
  const today = dayKey(new Date());
  const d = typeof sp.d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.d) ? sp.d : today;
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
      <Group label={dayTitle(d)}>
        <Card>
          {events.length ? (
            <Rows inset>
              {events.map(({ e, clientName }) => (
                <Row key={e.id} title={e.title} lead={e.allDay ? "день" : hm(e.startAt)} leadTone={e.title.startsWith("Консультация") ? "accent" : undefined}
                  sub={[clientName, e.location].filter(Boolean).join(" · ")} meta={e.allDay ? "весь день" : `до ${hm(e.endAt)}`}
                  href={e.clientId ? `/m/clients/${e.clientId}` : undefined} chevron={!!e.clientId} testId={`m-event-${e.title}`} />
              ))}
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
