import "server-only";
import { and, asc, eq, gte, lt, sql, type SQL } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, client, task, user } from "@/db/schema";
import { taskVisible } from "@/server/task-visible";

export async function listCalendar(from: Date, to: Date, who: "me" | "all" | string, meId: string) {
  const ew: SQL[] = [lt(calendarEvent.startAt, to), gte(calendarEvent.endAt, from)];
  const tw: SQL[] = [eq(task.status, "open"), gte(task.dueAt, from), lt(task.dueAt, to), taskVisible(meId)];
  const uid = who === "me" ? meId : who !== "all" ? who : null;
  if (uid) {
    ew.push(sql`(${uid} = any(${calendarEvent.attendeeIds}) or ${calendarEvent.createdBy} = ${uid})`);
    tw.push(eq(task.assigneeId, uid));
  }
  const { currentScope } = await import("@/server/scope");
  const scope = await currentScope();
  if (scope) {
    const own = (col: typeof calendarEvent.clientId | typeof task.clientId) => sql`(${col} is null or ${col} in (select id from client where owner_id = ${scope.owner}))`;
    ew.push(sql`(${scope.meId} = any(${calendarEvent.attendeeIds}) or ${own(calendarEvent.clientId)})`);
    tw.push(sql`(${task.assigneeId} = ${scope.meId} or ${own(task.clientId)})`);
  }
  const [events, tasks] = await Promise.all([
    db.select({ e: calendarEvent, clientName: client.name }).from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId)).where(and(...ew)).orderBy(asc(calendarEvent.startAt)),
    db.select({ t: task, clientName: client.name, assigneeName: user.name }).from(task).leftJoin(client, eq(client.id, task.clientId)).leftJoin(user, eq(user.id, task.assigneeId)).where(and(...tw)).orderBy(asc(task.dueAt)),
  ]);
  return { events, tasks };
}
