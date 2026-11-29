import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { documentVersion } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";

const MB = 1024 * 1024;
const total = sql<string>`coalesce(sum(${documentVersion.size}), 0)::text`;

export async function usageOf(userId: string) {
  const [r] = await db.select({ n: total }).from(documentVersion).where(eq(documentVersion.createdBy, userId));
  return Number(r.n);
}

export async function usageByUser() {
  const rows = await db.select({ userId: documentVersion.createdBy, n: total }).from(documentVersion).groupBy(documentVersion.createdBy);
  return new Map(rows.map((r) => [r.userId, Number(r.n)]));
}

/** Why a new file of this size may not be stored, or null. */
export async function quotaProblem(userId: string, size: number) {
  const s = (await getSetting("documents")).value;
  const quota = s.quotas[userId] ?? s.userQuotaMb;
  if (quota > 0 && (await usageOf(userId)) + size > quota * MB) return `Ваш лимит хранилища (${quota} МБ) исчерпан. Удалите ненужное или обратитесь к администратору.`;
  if (s.totalQuotaGb > 0) {
    const [r] = await db.select({ n: total }).from(documentVersion);
    if (Number(r.n) + size > s.totalQuotaGb * 1024 * MB) return `Общий лимит хранилища (${s.totalQuotaGb} ГБ) исчерпан. Обратитесь к администратору.`;
  }
  return null;
}
