/**
 * Рюрик background worker: run with
 *   node --conditions=react-server --import tsx src/worker/index.ts
 * (react-server condition turns `server-only` imports into no-ops outside Next).
 */
import "dotenv/config";
import { Worker, type Job } from "bullmq";
import { QUEUE, queue, redisConnection, type JobMap, type JobName } from "@/lib/queue";
import { processDocument } from "@/server/documents/process";
import { registerSchedules, handlers as extraHandlers } from "./handlers";

type Handler = (data: never, job: Job) => Promise<unknown>;
const handlers: Partial<Record<JobName, Handler>> = {
  "document.process": ((d: JobMap["document.process"]) => processDocument(d.documentId)) as Handler,
  ...extraHandlers,
};

const worker = new Worker(
  QUEUE,
  async (job) => {
    const h = handlers[job.name as JobName];
    if (!h) throw new Error(`No handler for ${job.name}`);
    return h(job.data as never, job);
  },
  { connection: redisConnection(), concurrency: 4 },
);

worker.on("completed", (job, res) => console.log(`[ok] ${job.name} ${job.id}`, res ? JSON.stringify(res).slice(0, 200) : ""));
worker.on("failed", (job, err) => console.error(`[fail] ${job?.name} ${job?.id}: ${err.message}`));

void import("@/server/documents/location").then((m) => m.forgetInterruptedMove()).catch((e) => console.error("storage move state", e));

registerSchedules(queue())
  .then(() => console.log("Рюрик worker started"))
  .catch((e) => console.error("schedule registration failed", e));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await worker.close();
    process.exit(0);
  });
}
