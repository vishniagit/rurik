import IORedis from "ioredis";
import { redisConnection } from "@/lib/queue";

const g = globalThis as unknown as { ryurikRedis?: IORedis };
/** Shared Redis client for small app features (presence, locks). */
export function redis() {
  g.ryurikRedis ??= new IORedis({ ...redisConnection(), maxRetriesPerRequest: 2, lazyConnect: false });
  return g.ryurikRedis;
}
