import type { Job, Queue } from "bullmq";
import type { JobMap, JobName } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";
import { syncAccount, syncAll } from "@/server/mail/sync";
import { analyzeInboxItem } from "@/server/ai/analyze";
import { remindersTick } from "@/server/reminders";
import { reportInboxResult, sendNotification, syncTelegramBot } from "@/server/telegram/bot";

type Handler = (data: never, job: Job) => Promise<unknown>;

export const handlers: Partial<Record<JobName, Handler>> = {
  "mail.sync": ((d: JobMap["mail.sync"]) => (d.accountId ? syncAccount(d.accountId) : syncAll())) as Handler,
  "inbox.analyze": ((d: JobMap["inbox.analyze"]) => analyzeInboxItem(d.itemId)) as Handler,
  "telegram.notify": ((d: JobMap["telegram.notify"]) => sendNotification(d.userId, d.text, d.url)) as Handler,
  "telegram.inboxResult": ((d: JobMap["telegram.inboxResult"]) => reportInboxResult(d.itemId)) as Handler,
  "reminders.tick": (() => remindersTick()) as Handler,
};

export async function registerSchedules(q: Queue) {
  const mail = (await getSetting("mail")).value;
  await q.upsertJobScheduler("mail-sync", { every: mail.syncIntervalMin * 60_000 }, { name: "mail.sync", data: {} });
  await q.upsertJobScheduler("reminders", { every: 60_000 }, { name: "reminders.tick", data: {} });
  await syncTelegramBot().catch((e) => console.error("telegram start failed", e.message));
  setInterval(() => void syncTelegramBot().catch((e) => console.error("telegram sync failed", e.message)), 30_000);
}
