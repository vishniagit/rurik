import type { Job, Queue } from "bullmq";
import type { JobMap, JobName } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";
import { syncAccount, syncAll } from "@/server/mail/sync";
import { analyzeInboxItem } from "@/server/ai/analyze";

type Handler = (data: never, job: Job) => Promise<unknown>;

export const handlers: Partial<Record<JobName, Handler>> = {
  "mail.sync": ((d: JobMap["mail.sync"]) => (d.accountId ? syncAccount(d.accountId) : syncAll())) as Handler,
  "inbox.analyze": ((d: JobMap["inbox.analyze"]) => analyzeInboxItem(d.itemId)) as Handler,
};

export async function registerSchedules(q: Queue) {
  const mail = (await getSetting("mail")).value;
  await q.upsertJobScheduler("mail-sync", { every: mail.syncIntervalMin * 60_000 }, { name: "mail.sync", data: {} });
}
