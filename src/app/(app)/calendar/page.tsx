import type { Metadata } from "next";
import { addDays, addMonths, endOfMonth, endOfWeek, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { listCalendar } from "@/server/calendar/queries";
import { activeUsers, clientOptions } from "@/server/crm";
import { CalendarView, type CalView } from "./calendar-view";

export const metadata: Metadata = { title: "Календарь" };
const TZ = "Europe/Moscow";

export default async function CalendarPage({ searchParams }: PageProps<"/calendar">) {
  const me = await requireUser();
  const sp = await searchParams;
  const view = (["month", "week", "day", "agenda"].includes(String(sp.view)) ? sp.view : "week") as CalView;
  const who = typeof sp.who === "string" ? sp.who : "me";
  const anchor = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? new TZDate(`${sp.date}T12:00:00`, TZ) : new TZDate(new Date(), TZ);
  const wk = { weekStartsOn: 1 as const };
  const [from, to] =
    view === "month" ? [startOfWeek(startOfMonth(anchor), wk), addDays(endOfWeek(endOfMonth(anchor), wk), 1)]
      : view === "week" ? [startOfWeek(anchor, wk), addDays(startOfWeek(anchor, wk), 7)]
        : view === "day" ? [startOfDay(anchor), addDays(startOfDay(anchor), 1)]
          : [startOfDay(anchor), addMonths(startOfDay(anchor), 1)];
  const [{ events, tasks }, users, clients, settings] = await Promise.all([
    listCalendar(new Date(from), new Date(to), who, me.id), activeUsers(), clientOptions(), getSetting("calendar"),
  ]);
  return (
    <CalendarView
      view={view} who={who} anchor={new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(anchor)}
      from={new Date(from).toISOString()} to={new Date(to).toISOString()} meId={me.id} users={users} clients={clients} settings={settings.value}
      canEdit={me.role !== "observer"}
      events={events.map(({ e, clientName }) => ({
        id: e.id, title: e.title, description: e.description, location: e.location, startAt: e.startAt.toISOString(), endAt: e.endAt.toISOString(),
        allDay: e.allDay, color: e.color, clientId: e.clientId, clientName, attendeeIds: e.attendeeIds, remindMinutes: e.remindMinutes, source: e.source,
      }))}
      tasks={tasks.map(({ t, clientName, assigneeName }) => ({
        id: t.id, title: t.title, dueAt: t.dueAt!.toISOString(), dueHasTime: t.dueHasTime, clientId: t.clientId, clientName, assigneeName, priority: t.priority,
      }))}
    />
  );
}
