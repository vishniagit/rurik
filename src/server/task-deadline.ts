import { sql } from "drizzle-orm";
import { task } from "@/db/schema";

/** A date without a clock time remains current through the end of the Moscow day. */
export const overdueTask = sql<boolean>`(${task.dueAt} < case when ${task.dueHasTime} then now()
    else date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow' end)`;
