import { Queue, type JobsOptions } from "bullmq";

export const QUEUE = process.env.RYURIK_QUEUE ?? "ryurik";

export type JobMap = {
  "director.extract": { id: string };
  "document.process": { documentId: string };
  "mail.sync": { accountId?: string };
  "mail.send": { outboxId: string };
  "inbox.analyze": { itemId: string };
  "telegram.notify": { userId: string; text: string; url?: string; buttons?: { text: string; data: string }[] };
  "telegram.inboxResult": { itemId: string };
  "reminders.tick": Record<string, never>;
  "backup.run": { manual?: boolean };
  "automations.event": { event: import("@/server/automations/emit").AutomationEvent; payload: import("@/server/automations/emit").EventPayload };
  "automations.tick": Record<string, never>;
  "mail.followups": Record<string, never>;
  "document.contract": { documentId: string };
  "contracts.daily": Record<string, never>;
  "calendar.sync": Record<string, never>;
  "consulting.daily": Record<string, never>;
  "mail.unsnooze": Record<string, never>;
  "network.watch": Record<string, never>;
  "document.link": { documentId: string };
  "documents.sync": Record<string, never>;
  "documents.purge": Record<string, never>;
  "storage.move": { target: string };
  "billing.daily": Record<string, never>;
  "registry.refresh": Record<string, never>;
  "assistant.telegram": { userId: string; chatId: number; text: string; replyTo?: number };
};
export type JobName = keyof JobMap;

export function redisConnection() {
  const url = new URL(process.env.REDIS_URL ?? "redis://127.0.0.1:6379");
  return { host: url.hostname, port: Number(url.port || 6379), password: url.password || undefined, maxRetriesPerRequest: null };
}

/**
 * Long, CPU- or disk-heavy jobs run in their own queue with few slots, so OCR, backups or a storage move never hold up
 * reminders, mail and the bot in the main queue.
 */
export const HEAVY_QUEUE = `${QUEUE}-heavy`;
export const HEAVY_JOBS: ReadonlySet<JobName> = new Set<JobName>([
  "director.extract", "document.process", "document.contract", "document.link", "documents.purge", "backup.run", "storage.move", "registry.refresh",
]);

const defaultJobOptions = { attempts: 3, backoff: { type: "exponential" as const, delay: 5000 }, removeOnComplete: 500, removeOnFail: 1000 };
const g = globalThis as unknown as { ryurikQueue?: Queue; ryurikHeavyQueue?: Queue };
export function queue() {
  g.ryurikQueue ??= new Queue(QUEUE, { connection: redisConnection(), defaultJobOptions });
  return g.ryurikQueue;
}
export function heavyQueue() {
  g.ryurikHeavyQueue ??= new Queue(HEAVY_QUEUE, { connection: redisConnection(), defaultJobOptions });
  return g.ryurikHeavyQueue;
}
/** The queue a job of this name goes to. */
export function queueFor(name: JobName) {
  return HEAVY_JOBS.has(name) ? heavyQueue() : queue();
}
export const allQueues = () => [queue(), heavyQueue()];

export async function enqueue<N extends JobName>(name: N, data: JobMap[N], opts?: JobsOptions) {
  return queueFor(name).add(name, data, opts);
}
