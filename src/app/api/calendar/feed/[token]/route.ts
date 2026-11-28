import { and, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, calendarFeedToken, user } from "@/db/schema";
import { buildIcs } from "@/server/calendar/ics";

/** Read-only iCalendar feed for phone/desktop calendar apps. Auth = secret token in the URL. */
export async function GET(_req: Request, ctx: RouteContext<"/api/calendar/feed/[token]">) {
  const { token } = await ctx.params;
  const t = token.replace(/\.ics$/, "");
  const [row] = await db.select({ userId: calendarFeedToken.userId, name: user.name, banned: user.banned }).from(calendarFeedToken)
    .innerJoin(user, eq(user.id, calendarFeedToken.userId)).where(eq(calendarFeedToken.token, t));
  if (!row || row.banned) return new Response("Not found", { status: 404 });
  const events = await db.select().from(calendarEvent)
    .where(and(gte(calendarEvent.endAt, new Date(Date.now() - 90 * 86_400_000)), sql`(${row.userId} = any(${calendarEvent.attendeeIds}) or ${calendarEvent.createdBy} = ${row.userId})`));
  return new Response(buildIcs(`Рюрик — ${row.name}`, events), {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300" },
  });
}
