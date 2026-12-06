"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { allQueues, enqueue, heavyQueue } from "@/lib/queue";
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
  if (parsed.data.enabled) await heavyQueue().upsertJobScheduler("backup", { pattern: `0 ${parsed.data.hour} * * *`, tz: "Europe/Moscow" }, { name: "backup.run", data: {} });
  else await heavyQueue().removeJobScheduler("backup");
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
  const failed = (await Promise.all(allQueues().map((q) => q.getFailed(0, 50)))).flat();
  for (const j of failed) await j.retry().catch(() => undefined);
  revalidatePath("/settings/system");
  return { ok: true, message: `Перезапущено задач: ${failed.length}` };
}

const offsiteSchema = z.object({
  enabled: z.boolean(), type: z.enum(["sftp", "s3", "local"]),
  host: z.string().trim().max(253).regex(/^([A-Za-z0-9][A-Za-z0-9.-]*)?$/, "Сервер — имя или IP-адрес"), port: z.number().int().min(1).max(65535), user: z.string().trim().max(64).regex(/^[a-zA-Z0-9._-]*$/, "Недопустимое имя"),
  path: z.string().trim().max(300), jump: z.string().trim().max(300).default(""), s3Endpoint: z.string().trim().max(300), s3Bucket: z.string().trim().max(100), s3Prefix: z.string().trim().max(200),
  localPath: z.string().trim().max(300),
  keepDaily: z.number().int().min(1).max(90), keepWeekly: z.number().int().min(0).max(52), keepMonthly: z.number().int().min(0).max(36),
  resticPassword: z.string().max(200).optional(), s3AccessKey: z.string().max(200).optional(), s3SecretKey: z.string().max(200).optional(),
});

export async function saveOffsiteSettings(v: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = offsiteSchema.safeParse(v);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте значения" };
  const { resticPassword, s3AccessKey, s3SecretKey, ...value } = parsed.data;
  if (resticPassword !== undefined && resticPassword !== "" && resticPassword.length < 12) return { ok: false, error: "Пароль копий — не короче 12 символов" };
  const { getSetting } = await import("@/lib/settings/store");
  const { validateTarget } = await import("./offsite");
  const current = await getSetting("offsite");
  const nextSecret = { ...current.secret, ...(resticPassword ? { resticPassword } : {}), ...(s3AccessKey ? { s3AccessKey } : {}), ...(s3SecretKey ? { s3SecretKey } : {}) };
  if (value.enabled) {
    const invalid = validateTarget(value, nextSecret);
    if (invalid) return { ok: false, error: invalid };
  }
  // A repository can't change its password here: the same target that was already initialised must keep it.
  const { repoString } = await import("./offsite");
  const sameTarget = current.value.initializedRepo === repoString(value);
  if (resticPassword && current.secret.resticPassword && resticPassword !== current.secret.resticPassword && sameTarget) {
    return { ok: false, error: "Это хранилище уже создано с другим паролем. Укажите новое место для копий или оставьте пароль пустым." };
  }
  const targetChanged = repoString(value) !== repoString(current.value);
  await setSetting("offsite", { ...value, ...(targetChanged ? { snapshots: 0, repoSize: 0, lastRun: undefined, lastCheck: undefined } : {}) },
    { resticPassword: resticPassword || undefined, s3AccessKey: s3AccessKey || undefined, s3SecretKey: s3SecretKey || undefined }, me.id);
  await audit(me.id, "settings.offsite", "app_setting", "offsite", { ...value });
  revalidatePath("/settings/backups");
  return { ok: true, message: "Настройки внешней копии сохранены" };
}

export async function checkOffsiteNow(): Promise<R> {
  await requireRole("admin");
  const { checkOffsite } = await import("./offsite");
  const r = await checkOffsite();
  revalidatePath("/settings/backups");
  return r.ok ? { ok: true, message: r.message } : { ok: false, error: r.message };
}

export async function backupKey(): Promise<R & { key?: string }> {
  await requireRole("admin");
  const { backupPublicKey } = await import("./offsite");
  try {
    return { ok: true, key: await backupPublicKey() };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const alertsSchema = z.object({
  enabled: z.boolean(), telegram: z.boolean(), push: z.boolean(),
  diskMinPct: z.number().min(1).max(50), mailLagHours: z.number().min(1).max(72), workerDownMin: z.number().int().min(2).max(120),
  backupMaxAgeHours: z.number().int().min(6).max(240), failedJobsMax: z.number().int().min(1).max(1000),
});

export async function saveAlertSettings(v: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = alertsSchema.safeParse(v);
  if (!parsed.success) return { ok: false, error: "Проверьте значения" };
  await setSetting("alerts", parsed.data, {}, me.id);
  await audit(me.id, "settings.alerts", "app_setting", "alerts", parsed.data);
  revalidatePath("/settings/alerts");
  return { ok: true, message: "Настройки оповещений сохранены" };
}

export async function runAlertsNow(): Promise<R> {
  await requireRole("admin");
  const { alertsTick } = await import("./alerts");
  const r = await alertsTick();
  revalidatePath("/settings/alerts");
  const bad = r.checks.filter((c) => !c.ok).length;
  return { ok: true, message: bad ? `Проблем: ${bad}. Отправлено оповещений: ${r.sent}` : "Всё в порядке" };
}

export async function sendTestAlert(): Promise<R> {
  const me = await requireRole("admin");
  const { deliverAlert } = await import("./alerts");
  const n = await deliverAlert("Проверка оповещений", `Тестовое сообщение от ${me.name}. Если вы его видите — оповещения работают.`);
  return n ? { ok: true, message: `Отправлено: ${n}` } : { ok: false, error: "Некуда отправить: подключите Telegram или push в профиле администратора" };
}
