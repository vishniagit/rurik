import "server-only";
import { readFile, statfs } from "node:fs/promises";
import { join } from "node:path";
import IORedis from "ioredis";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailSyncState } from "@/db/schema";
import { allQueues, redisConnection } from "@/lib/queue";
import { filesDir } from "@/server/documents/storage";

import { HEARTBEAT_KEY } from "./heartbeat";

async function gitCommit() {
  try {
    const head = (await readFile(join(process.cwd(), ".git/HEAD"), "utf8")).trim();
    if (!head.startsWith("ref:")) return head.slice(0, 7);
    return (await readFile(join(process.cwd(), ".git", head.slice(5)), "utf8")).trim().slice(0, 7);
  } catch {
    return "—";
  }
}

export async function systemStatus() {
  const redis = new IORedis(redisConnection());
  try {
    const [hb, counts, failed, [dbSize], fs, mail, commit] = await Promise.all([
      redis.get(HEARTBEAT_KEY),
      Promise.all(allQueues().map((q) => q.getJobCounts("waiting", "active", "delayed", "failed", "completed")))
        .then((all) => all.reduce<Record<string, number>>((sum, c) => { for (const [k, v] of Object.entries(c)) sum[k] = (sum[k] ?? 0) + v; return sum; }, {})),
      Promise.all(allQueues().map((q) => q.getFailed(0, 9))).then((all) => all.flat().sort((a, b) => (b.finishedOn ?? 0) - (a.finishedOn ?? 0)).slice(0, 10)),
      db.execute<{ size: string }>(sql`select pg_size_pretty(pg_database_size(current_database())) as size`),
      statfs(filesDir()).catch(() => null),
      db.select({ email: mailAccount.email, folder: mailSyncState.folder, syncedAt: mailSyncState.syncedAt, error: mailSyncState.error })
        .from(mailSyncState).innerJoin(mailAccount, sql`${mailAccount.id} = ${mailSyncState.accountId}`),
      gitCommit(),
    ]);
    const heartbeat = hb ? (JSON.parse(hb) as { at: string; telegram: string; pid: number }) : null;
    return {
      worker: heartbeat ? { ...heartbeat, alive: Date.now() - new Date(heartbeat.at).getTime() < 90_000 } : null,
      counts,
      failed: failed.map((j) => ({ id: j.id ?? "", name: j.name, reason: (j.failedReason ?? "").slice(0, 300), at: j.finishedOn ? new Date(j.finishedOn).toISOString() : null })),
      dbSize: dbSize?.size ?? "—",
      disk: fs ? { free: Number(fs.bavail) * Number(fs.bsize), total: Number(fs.blocks) * Number(fs.bsize) } : null,
      mail: mail.map((m) => ({ ...m, syncedAt: m.syncedAt?.toISOString() ?? null })),
      versions: { node: process.version, commit, appUrl: process.env.APP_URL ?? "" },
    };
  } finally {
    redis.disconnect();
  }
}
