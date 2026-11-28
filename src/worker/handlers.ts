import type { Job, Queue } from "bullmq";
import type { JobName } from "@/lib/queue";

type Handler = (data: never, job: Job) => Promise<unknown>;

/** Handlers added by later stages (mail, inbox AI, telegram, reminders, backups). */
export const handlers: Partial<Record<JobName, Handler>> = {};

export async function registerSchedules(q: Queue) {
  void q;
}
