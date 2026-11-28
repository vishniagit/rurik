import { eq } from "drizzle-orm";
import { db } from "@/db";
import { appSetting } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/secrets";

export type CheckStatus = { ok: boolean; at: string; message: string };

export type SettingsMap = {
  ai: {
    value: {
      model: string; proxyUrl?: string; lastCheck?: CheckStatus;
      enabled: boolean; autoApply: boolean; autoApplyConfidence: number; instructions: string; analyzeEmails: boolean; monthlyBudgetUsd: number;
    };
    secret: { apiKey?: string };
  };
  telegram: {
    value: {
      botUsername?: string; botName?: string; proxyUrl?: string; lastCheck?: CheckStatus;
      intakeEnabled: boolean; transcribeVoice: boolean; whisperModel: "base" | "small" | "medium"; whisperDevice: "cpu" | "gpu";
    };
    secret: { token?: string };
  };
  backup: {
    value: { enabled: boolean; hour: number; keepDays: number; includeFiles: boolean; lastRun?: CheckStatus };
    secret: Record<string, never>;
  };
  push: {
    value: { publicKey?: string };
    secret: { privateKey?: string };
  };
  templates: {
    value: { items: { id: string; name: string; subject: string; body: string }[] };
    secret: Record<string, never>;
  };
  calendar: {
    value: { defaultRemindMinutes: number; dayStartHour: number; dayEndHour: number; defaultDurationMin: number };
    secret: Record<string, never>;
  };
  mail: {
    value: { syncIntervalMin: number; loadRemoteImages: boolean; autoLinkClients: boolean };
    secret: Record<string, never>;
  };
  documents: {
    value: { maxUploadMb: number; ocrEnabled: boolean; ocrLangs: string };
    secret: Record<string, never>;
  };
  domain: {
    value: { domain?: string; targetIp?: string; zoneName?: string; recordId?: string; lastCheck?: CheckStatus; appliedAt?: string };
    secret: { cloudflareToken?: string };
  };
};
export type SettingKey = keyof SettingsMap;

const DEFAULTS: { [K in SettingKey]: SettingsMap[K]["value"] } = {
  ai: { model: "claude-opus-5-5", enabled: true, autoApply: false, autoApplyConfidence: 0.9, instructions: "", analyzeEmails: true, monthlyBudgetUsd: 0 },
  telegram: { intakeEnabled: true, transcribeVoice: true, whisperModel: "small", whisperDevice: "cpu" },
  domain: { targetIp: "10.77.0.14" },
  documents: { maxUploadMb: 200, ocrEnabled: true, ocrLangs: "rus+eng" },
  backup: { enabled: true, hour: 3, keepDays: 14, includeFiles: true },
  push: {},
  templates: { items: [
    { id: "kp", name: "Коммерческое предложение", subject: "Коммерческое предложение", body: "Добрый день, {контакт}!\n\nНаправляем коммерческое предложение для {клиент}. Цены действуют до конца месяца.\nБудем рады ответить на вопросы." },
    { id: "invoice", name: "Счёт на оплату", subject: "Счёт на оплату", body: "Добрый день!\n\nВо вложении счёт на оплату для {клиент}. Просим подтвердить получение." },
    { id: "thanks", name: "Спасибо за заказ", subject: "Спасибо за заказ", body: "Добрый день, {контакт}!\n\nСпасибо за заказ. Отгрузка запланирована, сообщим трек-номер дополнительно." },
  ] },
  calendar: { defaultRemindMinutes: 30, dayStartHour: 8, dayEndHour: 20, defaultDurationMin: 60 },
  mail: { syncIntervalMin: 2, loadRemoteImages: false, autoLinkClients: true },
};

export async function getSetting<K extends SettingKey>(
  key: K,
): Promise<{ value: SettingsMap[K]["value"]; secret: SettingsMap[K]["secret"]; updatedAt: Date | null }> {
  const [row] = await db.select().from(appSetting).where(eq(appSetting.key, key));
  const value = { ...DEFAULTS[key], ...((row?.value ?? {}) as SettingsMap[K]["value"]) };
  const secret = row?.secret ? (JSON.parse(decryptSecret(row.secret)) as SettingsMap[K]["secret"]) : {};
  return { value, secret, updatedAt: row?.updatedAt ?? null };
}

/**
 * Merge-update a setting. In `secretPatch`, `undefined` keeps the stored value and `""` clears it,
 * so forms can leave secret fields blank to mean «не менять».
 */
export async function setSetting<K extends SettingKey>(
  key: K,
  valuePatch: Partial<SettingsMap[K]["value"]>,
  secretPatch: Partial<Record<keyof SettingsMap[K]["secret"], string | undefined>>,
  userId: string | null,
) {
  const current = await getSetting(key);
  const value = { ...current.value, ...valuePatch };
  const secret: Record<string, string> = { ...(current.secret as Record<string, string>) };
  for (const [k, v] of Object.entries(secretPatch) as [string, string | undefined][]) {
    if (v === undefined) continue;
    if (v === "") delete secret[k];
    else secret[k] = v;
  }
  const encrypted = Object.keys(secret).length ? encryptSecret(JSON.stringify(secret)) : null;
  await db
    .insert(appSetting)
    .values({ key, value, secret: encrypted, updatedBy: userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSetting.key, set: { value, secret: encrypted, updatedBy: userId, updatedAt: new Date() } });
  return { value, secret: secret as SettingsMap[K]["secret"] };
}

export function checkStatus(ok: boolean, message: string): CheckStatus {
  return { ok, message, at: new Date().toISOString() };
}
