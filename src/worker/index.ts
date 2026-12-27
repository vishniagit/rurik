/**
 * Рюрик background worker: run with
 *   node --conditions=react-server --import tsx src/worker/index.ts
 * (react-server condition turns `server-only` imports into no-ops outside Next).
 */
import "../lib/assistant-startup.mjs";
import "dotenv/config";
import { Worker, type Job } from "bullmq";
import { HEAVY_QUEUE, QUEUE, heavyQueue, queue, redisConnection, type JobMap, type JobName } from "@/lib/queue";
import { processDocument } from "@/server/documents/process";
import { registerSchedules, handlers as extraHandlers } from "./handlers";

type Handler = (data: never, job: Job) => Promise<unknown>;
const handlers: Partial<Record<JobName, Handler>> = {
  "document.process": ((d: JobMap["document.process"]) => processDocument(d.documentId)) as Handler,
  ...extraHandlers,
};

const run = async (job: Job) => {
  const h = handlers[job.name as JobName];
  if (!h) throw new Error(`No handler for ${job.name}`);
  return h(job.data as never, job);
};
// Quick jobs (reminders, mail, bot, sync) and heavy ones (OCR, backups, storage) never compete for the same slots.
const workers = [
  new Worker(QUEUE, run, { connection: redisConnection(), concurrency: 4 }),
  new Worker(HEAVY_QUEUE, run, { connection: redisConnection(), concurrency: 2 }),
];
for (const w of workers) {
  w.on("completed", (job, res) => console.log(`[ok] ${job.name} ${job.id}`, res ? JSON.stringify(res).slice(0, 200) : ""));
  w.on("failed", (job, err) => console.error(`[fail] ${job?.name} ${job?.id}: ${err.message}`));
}

void import("@/server/documents/location").then((m) => m.forgetInterruptedMove()).catch((e) => console.error("storage move state", e));

// After a reboot the database and Redis containers may come up later than this process: keep trying.
void (async () => {
  for (let attempt = 1; ; attempt++) {
    try {
      await registerSchedules(queue(), heavyQueue());
      console.log("Рюрик worker started");
      return;
    } catch (e) {
      console.error(`schedule registration failed (attempt ${attempt}), retrying:`, (e as Error).message);
      await new Promise((r) => setTimeout(r, Math.min(30_000, 2_000 * attempt)));
    }
  }
})();

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await Promise.all(workers.map((w) => w.close()));
    process.exit(0);
  });
}
