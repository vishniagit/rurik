"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { enqueue, queue } from "@/lib/queue";
import { setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string };

const backupSchema = z.object({
  enabled: z.boolean(), hour: z.number().int().min(0).max(23), keepDays: z.number().int().min(1).max(365), includeFiles: z.boolean(),
});

export async function saveBackupSettings(v: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = backupSchema.safeParse(v);
  if (!parsed.success) return { ok: false, error: "Проверьте значения" };
  await setSetting("backup", parsed.data, {}, me.id);
  if (parsed.data.enabled) await queue().upsertJobScheduler("backup", { pattern: `0 ${parsed.data.hour} * * *`, tz: "Europe/Moscow" }, { name: "backup.run", data: {} });
  else await queue().removeJobScheduler("backup");
  await audit(me.id, "settings.backup", "app_setting", "backup", parsed.data);
  revalidatePath("/settings/backups");
  return { ok: true, message: "Настройки резервного копирования сохранены" };
}

export async function backupNow(): Promise<R> {
  const me = await requireRole("admin");
  await enqueue("backup.run", { manual: true }, { jobId: `backup-now-${Math.floor(Date.now() / 60000)}`, attempts: 1 });
  await audit(me.id, "backup.manual");
  return { ok: true, message: "Создаём копию — обновите страницу через минуту" };
}

export async function retryFailedJobs(): Promise<R> {
  await requireRole("admin");
  const failed = await queue().getFailed(0, 50);
  for (const j of failed) await j.retry().catch(() => undefined);
  revalidatePath("/settings/system");
  return { ok: true, message: `Перезапущено задач: ${failed.length}` };
}
