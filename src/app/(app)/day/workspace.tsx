import { directorOnly } from "@/lib/portal.mjs";
import { and, desc, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db";
import { task } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { isDelegated } from "@/lib/task-flow";
import { clientOptions, listTasks } from "@/server/crm";
import { localEnabled } from "@/server/assistant/local-model";
import { taskVisible } from "@/server/task-visible";
import { listCalendar } from "@/server/calendar/queries";
import { whisperStatus } from "@/server/telegram/transcribe";
import { dayKey, dayStart, dayEnd, hm } from "@/app/m/dates";
import { DayChat } from "./day-chat";
import "./day.css";
import { Director } from "@/app/m/director/director";
import { enabled } from "@/server/director/access";
import { observedOwners } from "@/server/director/observe";


export async function DayWorkspace({leader=false}:{leader?:boolean}) {
  const me = await requireUser();
  const today = dayKey(new Date());
  if (leader && me.role === "admin" && enabled()) {
    // The director loads its scoped tasks via /api/director. Do not serialize CRM day data into the page.
    const {value} = await getSetting("telegram");
    const voice = whisperStatus(value.whisperModel, value.whisperDevice);
    const observes = (await observedOwners(me.id)).map((o) => o.name);
    return <Director observes={observes} plan={{today,tasks:[],meetings:[],finished:[]}} voiceReady={voice.binary && voice.model && voice.ffmpeg}/>;
  }
  const from = dayStart(today), to = dayEnd(today);
  const [rows, calendar, closed, settings, clients, review] = await Promise.all([
    listTasks("today", "me", me.id, "mine"),
    directorOnly()?{events:[]}:listCalendar(from, to, "me", me.id),
    db.select({ title:task.title }).from(task).where(and(eq(task.assigneeId, me.id), taskVisible(me.id),
      eq(task.status,"done"), gte(task.completedAt,from), lt(task.completedAt,to))).orderBy(desc(task.completedAt)),
    getSetting("telegram"),
    localEnabled()&&!directorOnly()?clientOptions():[],
    leader ? listTasks("review", "me", me.id, "check") : [],
  ]);
  const voice = whisperStatus(settings.value.whisperModel, settings.value.whisperDevice);
  const tasks = rows.map(({task:t}) => ({
    id:t.id, title:t.title, date:t.dueAt ? dayKey(t.dueAt) : today, time:t.dueAt && t.dueHasTime ? hm(t.dueAt) : "",
    high:t.priority==="high", delegated:isDelegated(t),
  })).sort((a,b) => Number(a.date===today)-Number(b.date===today) || Number(b.high)-Number(a.high) ||
    a.date.localeCompare(b.date) || (a.time || "24:00").localeCompare(b.time || "24:00"));
  const meetings = calendar.events.filter(({e})=> e.endAt > from).map(({e})=>({
    id:e.id, title:e.title, allDay:e.allDay, time:e.allDay ? "Весь день" : e.startAt < from ? "00:00" : hm(e.startAt),
    end:e.endAt >= to ? "24:00" : hm(e.endAt),
  }));
  return <DayChat leader={leader} reviewCount={review.length} key={me.id + today} plan={{today, tasks, meetings, finished:closed.map(t=>t.title)}}
    local={localEnabled()} clients={clients} voiceReady={voice.binary && voice.model} canEdit={me.role!=="observer"} admin={me.role==="admin"} />;
}
