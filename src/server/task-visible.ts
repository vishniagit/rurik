import { sql, type SQL } from "drizzle-orm";
import { task } from "@/db/schema";

/**
 * Personal («личные») tasks are seen only by their assignee, who is always their author — not by other admins either.
 * `viewerId` null is a team-wide view (reports, automations, summaries): personal tasks are never in it.
 * Every query that reads task titles or counts and is not limited to «assignee = viewer» must add this.
 */
export function taskVisible(viewerId: string | null): SQL {
  return viewerId ? sql`(not ${task.isPrivate} or ${task.assigneeId} = ${viewerId})` : sql`not ${task.isPrivate}`;
}

/** The same rule for raw SQL over `task t`. */
export const taskVisibleRaw = (viewerId: string | null) => viewerId ? sql`(not t.is_private or t.assignee_id = ${viewerId})` : sql`not t.is_private`;
