import type { Job, Queue } from "bullmq";
import type { JobMap, JobName } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";
import { syncAccount, syncAll } from "@/server/mail/sync";
import { analyzeInboxItem } from "@/server/ai/analyze";
import { remindersTick } from "@/server/reminders";
import { reportInboxResult, sendNotification, syncTelegramBot, telegramBot } from "@/server/telegram/bot";
import { runBackup } from "@/server/system/backup";
import { HEARTBEAT_KEY } from "@/server/system/heartbeat";
import IORedis from "ioredis";
import { redisConnection } from "@/lib/queue";

type Handler = (data: never, job: Job) => Promise<unknown>;

export const handlers: Partial<Record<JobName, Handler>> = {
  "director.extract": (async (d: JobMap["director.extract"]) => (await import("@/server/director/files")).extract(d.id)) as Handler,
  "mail.sync": ((d: JobMap["mail.sync"]) => (d.accountId ? syncAccount(d.accountId) : syncAll())) as Handler,
  "inbox.analyze": ((d: JobMap["inbox.analyze"]) => analyzeInboxItem(d.itemId)) as Handler,
  "telegram.notify": ((d: JobMap["telegram.notify"]) => sendNotification(d.userId, d.text, d.url, d.buttons)) as Handler,
  "telegram.inboxResult": ((d: JobMap["telegram.inboxResult"]) => reportInboxResult(d.itemId)) as Handler,
  "reminders.tick": (() => remindersTick()) as Handler,
  "backup.run": (() => runBackup()) as Handler,
  "automations.event": (async (d: JobMap["automations.event"]) => (await import("@/server/automations/engine")).runEvent(d.event, d.payload)) as Handler,
  "mail.send": (async (d: JobMap["mail.send"]) => (await import("@/server/mail/workflow")).sendOutbox(d.outboxId)) as Handler,
  "document.contract": (async (d: JobMap["document.contract"]) => (await import("@/server/documents/contracts")).analyzeContract(d.documentId)) as Handler,
  "document.link": (async (d: { documentId: string }) => (await import("@/server/documents/linking")).linkDocument(d.documentId)) as Handler,
  "documents.sync": (async () => (await import("@/server/documents/folders")).syncClientFolders()) as Handler,
  "documents.purge": (async () => (await import("@/server/documents/trash")).purgeExpired()) as Handler,
  "storage.move": (async (d: { target: string }) => (await import("@/server/documents/location")).moveStorage(d.target)) as Handler,
  "network.watch": (async () => (await import("@/server/network/watch")).networkWatch()) as Handler,
  "mail.unsnooze": (async () => (await import("@/server/mail/workflow")).unsnoozeTick()) as Handler,
  "consulting.daily": (async () => (await import("@/server/consulting/service")).consultingDaily()) as Handler,
  "calendar.sync": (async () => (await import("@/server/calendar/caldav")).syncAllCalendars()) as Handler,
  "contracts.daily": (async () => (await import("@/server/documents/contracts")).contractsTick()) as Handler,
  "mail.followups": (async () => (await import("@/server/mail/workflow")).followupsTick()) as Handler,
  "automations.tick": (async () => (await import("@/server/automations/engine")).automationsTick()) as Handler,
  "billing.daily": (async () => (await import("@/server/billing/service")).overdueTick()) as Handler,
  "registry.refresh": (async () => (await import("@/server/registry")).registryRefreshTick()) as Handler,
  "assistant.telegram": (async (d: JobMap["assistant.telegram"]) => (await import("@/server/telegram/bot")).answerAssistant(d)) as Handler,
};

export async function registerSchedules(q: Queue, heavy: Queue) {
  const mail = (await getSetting("mail")).value;
  await q.upsertJobScheduler("mail-sync", { every: mail.syncIntervalMin * 60_000 }, { name: "mail.sync", data: {} });
  await q.upsertJobScheduler("reminders", { every: 60_000 }, { name: "reminders.tick", data: {} });
  await q.upsertJobScheduler("documents-sync", { every: Number(process.env.DOCUMENTS_SYNC_MS ?? 120_000) }, { name: "documents.sync", data: {} });
  // Heavy jobs live in their own queue; drop schedules an older version registered in the main one.
  for (const id of ["documents-purge", "registry", "backup"]) await q.removeJobScheduler(id).catch(() => undefined);
  await heavy.upsertJobScheduler("documents-purge", { pattern: "40 3 * * *", tz: "Europe/Moscow" }, { name: "documents.purge", data: {} });
  await q.upsertJobScheduler("network-watch", { every: 5 * 60_000 }, { name: "network.watch", data: {} });
  await q.upsertJobScheduler("mail-unsnooze", { every: 5 * 60_000 }, { name: "mail.unsnooze", data: {} });
  await q.upsertJobScheduler("consulting-daily", { pattern: "30 18 * * 1-6", tz: "Europe/Moscow" }, { name: "consulting.daily", data: {} });
  await q.upsertJobScheduler("calendar-sync", { every: 10 * 60_000 }, { name: "calendar.sync", data: {} });
  await q.upsertJobScheduler("contracts-daily", { pattern: "15 9 * * *", tz: "Europe/Moscow" }, { name: "contracts.daily", data: {} });
  await q.upsertJobScheduler("mail-followups", { every: 15 * 60_000 }, { name: "mail.followups", data: {} });
  await q.upsertJobScheduler("automations", { every: 60 * 60_000 }, { name: "automations.tick", data: {} });
  await q.upsertJobScheduler("billing-daily", { pattern: "0 10 * * *", tz: "Europe/Moscow" }, { name: "billing.daily", data: {} });
  await heavy.upsertJobScheduler("registry", { pattern: "30 4 * * *", tz: "Europe/Moscow" }, { name: "registry.refresh", data: {} });
  const backup = (await getSetting("backup")).value;
  if (backup.enabled) await heavy.upsertJobScheduler("backup", { pattern: `0 ${backup.hour} * * *`, tz: "Europe/Moscow" }, { name: "backup.run", data: {} });
  const redis = new IORedis(redisConnection());
  let tgState = "off";
  const beat = () => redis.set(HEARTBEAT_KEY, JSON.stringify({ at: new Date().toISOString(), pid: process.pid, telegram: telegramBot() ? "running" : tgState }), "EX", 300).catch(() => undefined);
  void beat();
  setInterval(beat, 20_000);
  await syncTelegramBot().catch((e) => { tgState = "error"; console.error("telegram start failed", e.message); });
  setInterval(() => void syncTelegramBot().catch((e) => console.error("telegram sync failed", e.message)), 30_000);
  const { syncClientBot } = await import("@/server/clientbot/bot");
  await syncClientBot().catch((e) => console.error("client bot start failed", e.message));
  setInterval(() => void syncClientBot().catch((e) => console.error("client bot sync failed", e.message)), Number(process.env.TELEGRAM_SYNC_MS ?? 30_000));
}
