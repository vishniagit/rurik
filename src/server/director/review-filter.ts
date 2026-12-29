import { sql } from "drizzle-orm";
import { appSetting } from "@/db/schema";

export const reviewKey = "directorReview";

/** Recheck access alongside the account lookup without an extra round trip. */
export function directorEditor(id: string) {
  return sql`not exists (select 1 from ${appSetting} where ${appSetting.key} = ${reviewKey}
    and ${appSetting.value}->>'viewerId' = ${id})`;
}
