import { eq } from "drizzle-orm";
import { db, type Db } from "@/db";
import { appSetting } from "@/db/schema";
import { decryptSecret, encryptSecret } from "@/lib/secrets";

export type CheckStatus = { ok: boolean; at: string; message: string };

/** A Telegram group the cabinet's bot was added to. Only "on" groups are read, from `since`. */
export type BotGroup = {
  key: string; groupId: string; title: string; state: "new" | "on" | "off";
  admin?: boolean; left?: boolean; since?: string; chatId?: string;
  /** Size reported by Telegram, the bot included. */
  size?: number;
};

export type SettingsMap = {
  ai: {
    value: {
      model: string; proxyUrl?: string; lastCheck?: CheckStatus;
      enabled: boolean; autoApply: boolean; autoApplyConfidence: number; instructions: string; analyzeEmails: boolean; monthlyBudgetUsd: number;
      maskPii: boolean; assistantEnabled: boolean;
    };
    secret: { apiKey?: string };
  };
  network: { value: { mode: "any" | "local" | "list"; allow: string[] }; secret: Record<string, never> };
  netstate: { value: { addresses: string[] }; secret: Record<string, never> };
  directorBot: {
    value: {
      enabled: boolean; ownerId?: string; botUsername?: string; botId?: string;
      pairingExpiresAt?: string; revision?: string;
      /** Telegram accounts admitted to the owner's cabinet. `key` is the public handle, the Telegram ID stays on the server. */
      accounts?: { key: string; telegramId: string; linkedAt: string; name?: string }[];
      /** One account of an installation linked before `accounts` existed. Read through linkedAccounts(). */
      telegramId?: string; linkedAt?: string;
      groups?: BotGroup[];
    };
    secret: { token?: string; pairingCode?: string };
  };
  telegram: {
    value: {
      botUsername?: string; botName?: string; proxyUrl?: string; lastCheck?: CheckStatus;
      intakeEnabled: boolean; intakeGroupIds: string[]; manualGroupIds: string[]; groupReaders: Record<string,string[]>; groupVoice: boolean; transcribeVoice: boolean; voiceCommands: boolean; webLogin: boolean; whisperModel: "base" | "small" | "medium"; whisperDevice: "cpu" | "gpu";
    };
    secret: { token?: string };
  };
  backup: {
    value: { enabled: boolean; hour: number; keepDays: number; includeFiles: boolean; lastRun?: CheckStatus };
    secret: Record<string, never>;
  };
  offsite: {
    value: {
      enabled: boolean; type: "sftp" | "s3" | "local";
      host: string; port: number; user: string; path: string;
      /** Optional intermediate SSH server «user@host[:port]» (the backup host is only reachable through it). */
      jump: string;
      s3Endpoint: string; s3Bucket: string; s3Prefix: string; localPath: string;
      keepDaily: number; keepWeekly: number; keepMonthly: number;
      lastRun?: CheckStatus; lastCheck?: CheckStatus; snapshots?: number; repoSize?: number;
      /** Repository string that was created/opened with the stored password. */
      initializedRepo?: string;
    };
    secret: { resticPassword?: string; s3AccessKey?: string; s3SecretKey?: string };
  };
  alerts: {
    value: {
      enabled: boolean; telegram: boolean; push: boolean;
      diskMinPct: number; mailLagHours: number; workerDownMin: number; backupMaxAgeHours: number; failedJobsMax: number;
      lastCheckAt?: string;
    };
    secret: Record<string, never>;
  };
  crm: {
    value: { noShowBillable: boolean; lowPackageMinutes: number; askLossReason: boolean; servicesOnly: boolean; defaultFormat: "online" | "office" | "phone" | "visit" };
    secret: Record<string, never>;
  };
  clientBot: {
    value: { enabled: boolean; botUsername?: string; botName?: string; lastCheck?: CheckStatus; greeting: string; offHoursReply: string; askPhone: boolean };
    secret: { token?: string };
  };
  /** «Запуск системы» card on «Сводка»: hidden by an admin. */
  onboarding: { value: { dismissed: boolean }; secret: Record<string, never> };
  /** Demo data added from Настройки → Импорт и экспорт; the exact rows to remove later. */
  demo: {
    value: { clients: string[]; events: string[]; createdAt?: string };
    secret: Record<string, never>;
  };
  security: {
    value: { require2fa: boolean; ownClientsOnly: boolean };
    secret: Record<string, never>;
  };
  dadata: {
    value: { autoEnrich: boolean; lastCheck?: CheckStatus };
    secret: { apiKey?: string };
  };
  company: {
    value: {
      name: string; legalName: string; inn: string; kpp: string; ogrn: string; address: string;
      bankName: string; bic: string; corrAccount: string; account: string;
      director: string; directorPost: string; accountant: string; phone: string; email: string; website: string;
      vatMode: "none" | "vat"; vatRate: number; hasLogo?: boolean; hasStamp?: boolean; hasSign?: boolean;
    };
    secret: Record<string, never>;
  };
  billing: {
    value: {
      prefixes: { quote: string; invoice: string; act: string; contract: string };
      dueDays: number; quoteValidDays: number; overdueRemindDays: number;
      customTemplates: { quote?: string; invoice?: string; act?: string; contract?: string };
      invoiceNote: string;
    };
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
    value: {
      maxUploadMb: number; ocrEnabled: boolean; ocrLangs: string;
      /** Find the client of an unlinked file by its text, and file it. */
      autoLink: boolean; autoLinkConfidence: number; summaries: boolean;
      /** Subfolders of a client folder. */
      categories: string[];
      /** 0 = no limit. `quotas` overrides the common one per person, in MB. */
      userQuotaMb: number; totalQuotaGb: number; quotas: Record<string, number>;
      trashDays: number;
    };
    secret: Record<string, never>;
  };
  storageMove: { value: { state: "idle" | "running" | "done" | "failed"; target?: string; message?: string; at?: string }; secret: Record<string, never> };
  domain: {
    value: { domain?: string; targetIp?: string; zoneName?: string; recordId?: string; lastCheck?: CheckStatus; appliedAt?: string };
    secret: { cloudflareToken?: string };
  };
};
export type SettingKey = keyof SettingsMap;
export type BotAccount = NonNullable<SettingsMap["directorBot"]["value"]["accounts"]>[number];
export const MAX_BOT_ACCOUNTS = 10;
export function linkedAccounts(v: SettingsMap["directorBot"]["value"]): BotAccount[] {
  if (v.accounts) return v.accounts;
  return v.telegramId ? [{ key: "first", telegramId: v.telegramId, linkedAt: v.linkedAt ?? "" }] : [];
}

const DEFAULTS: { [K in SettingKey]: SettingsMap[K]["value"] } = {
  directorBot: { enabled: false },
  ai: { model: "claude-opus-5-5", enabled: true, autoApply: false, autoApplyConfidence: 0.9, instructions: "", analyzeEmails: true, monthlyBudgetUsd: 0, maskPii: false, assistantEnabled: true },
  telegram: { intakeEnabled: true, intakeGroupIds: [], manualGroupIds: [], groupReaders: {}, groupVoice: false, transcribeVoice: true, voiceCommands: true, webLogin: true, whisperModel: "small", whisperDevice: "cpu" },
  domain: { targetIp: "10.77.0.14" },
  network: { mode: "any", allow: [] },
  netstate: { addresses: [] },
  storageMove: { state: "idle" },
  documents: {
    maxUploadMb: 200, ocrEnabled: true, ocrLangs: "rus+eng", autoLink: true, autoLinkConfidence: 0.85, summaries: true,
    categories: ["Договоры", "Счета и акты", "Консультации", "Переписка", "Материалы", "Прочее"],
    userQuotaMb: 0, totalQuotaGb: 0, quotas: {}, trashDays: 30,
  },
  backup: { enabled: true, hour: 3, keepDays: 14, includeFiles: true },
  offsite: {
    enabled: false, type: "sftp", host: "10.10.1.88", port: 22, user: "ryurik-bk", path: "/mnt/archive/ryurik/restic", jump: "vishnia@10.77.0.2",
    s3Endpoint: "https://storage.yandexcloud.net", s3Bucket: "", s3Prefix: "ryurik", localPath: "",
    keepDaily: 7, keepWeekly: 4, keepMonthly: 6,
  },
  alerts: { enabled: true, telegram: true, push: true, diskMinPct: 10, mailLagHours: 2, workerDownMin: 5, backupMaxAgeHours: 30, failedJobsMax: 20 },
  security: { require2fa: false, ownClientsOnly: false },
  crm: { noShowBillable: false, lowPackageMinutes: 120, askLossReason: true, servicesOnly: true, defaultFormat: "online" },
  clientBot: {
    enabled: true, askPhone: true,
    greeting: "Здравствуйте! Это чат с нашей компанией. Напишите ваш вопрос — менеджер ответит здесь же.",
    offHoursReply: "",
  },
  dadata: { autoEnrich: true },
  company: {
    name: "", legalName: "", inn: "", kpp: "", ogrn: "", address: "", bankName: "", bic: "", corrAccount: "", account: "",
    director: "", directorPost: "Генеральный директор", accountant: "", phone: "", email: "", website: "", vatMode: "none", vatRate: 22,
  },
  billing: {
    prefixes: { quote: "КП-", invoice: "", act: "", contract: "Д-" },
    dueDays: 5, quoteValidDays: 14, overdueRemindDays: 1, customTemplates: {},
    invoiceNote: "Оплата данного счёта означает согласие с условиями оказания услуг.",
  },
  push: {},
  demo: { clients: [], events: [] },
  onboarding: { dismissed: false },
  templates: { items: [
    { id: "kp", name: "Коммерческое предложение", subject: "Коммерческое предложение", body: "Добрый день, {контакт}!\n\nНаправляем коммерческое предложение для {клиент}: состав работ, сроки и стоимость.\nЕсли удобно, обсудим детали на короткой встрече — предложите время.\n\nС уважением," },
    { id: "invoice", name: "Счёт на оплату", subject: "Счёт на оплату", body: "Добрый день!\n\nВо вложении счёт на оплату для {клиент}. Просим подтвердить получение.\n\nС уважением," },
    { id: "booking", name: "Подтверждение консультации", subject: "Консультация: подтверждение", body: "Добрый день, {контакт}!\n\nПодтверждаем консультацию. Пожалуйста, заранее пришлите документы и вопросы, которые хотите разобрать, — так встреча пройдёт быстрее.\n\nЕсли планы изменятся, предупредите нас, пожалуйста, за день.\n\nС уважением," },
    { id: "summary", name: "Итоги консультации", subject: "Итоги консультации", body: "Добрый день, {контакт}!\n\nСпасибо за встречу. Коротко фиксируем, о чём договорились:\n\n1. …\n2. …\n\nСледующий шаг: …\n\nС уважением," },
    { id: "reminder", name: "Напоминание об оплате", subject: "Напоминание об оплате", body: "Добрый день!\n\nНапоминаем об оплате счёта для {клиент}. Если оплата уже прошла, пришлите, пожалуйста, платёжное поручение — мы отметим её у себя.\n\nС уважением," },
  ] },
  calendar: { defaultRemindMinutes: 30, dayStartHour: 8, dayEndHour: 20, defaultDurationMin: 60 },
  mail: { syncIntervalMin: 2, loadRemoteImages: false, autoLinkClients: true },
};

export async function getSetting<K extends SettingKey>(
  key: K,
  source: Pick<Db, "select"> = db,
): Promise<{ value: SettingsMap[K]["value"]; secret: SettingsMap[K]["secret"]; updatedAt: Date | null }> {
  const [row] = await source.select().from(appSetting).where(eq(appSetting.key, key));
  const value = { ...DEFAULTS[key], ...((row?.value ?? {}) as SettingsMap[K]["value"]) };
  const secret = row?.secret ? (JSON.parse(decryptSecret(row.secret)) as SettingsMap[K]["secret"]) : {};
  return { value, secret, updatedAt: row?.updatedAt ?? null };
}

type Transaction = Parameters<Parameters<Db["transaction"]>[0]>[0];
export class BotTokenConflict extends Error {
  constructor() { super("Этот бот уже используется в другом подключении. Создайте отдельного бота в @BotFather."); }
}

// Serialize setup with initial /start and changes from the other two integration forms.
// Compare the stable bot ID as BotFather can issue a replacement token for the same bot.
export async function lockBotSettings(tx: Transaction) {
  await tx.insert(appSetting).values({ key: "directorBot", value: {enabled:false} }).onConflictDoNothing();
  await tx.select({key:appSetting.key}).from(appSetting).where(eq(appSetting.key,"directorBot")).for("update");
}
export async function checkBotIdentity(tx: Transaction, surface: "telegram" | "clientBot" | "directorBot", token: string) {
  const botId = token.split(":")[0];
  for (const key of ["telegram", "clientBot", "directorBot"] as const) {
    if (key === surface) continue;
    const saved = await getSetting(key,tx);
    if (saved.secret.token?.split(":")[0] === botId) throw new BotTokenConflict();
  }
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
  if (key === "telegram" || key === "clientBot") {
    return db.transaction(async tx => {
      await lockBotSettings(tx);
      const token = (secretPatch as {token?: string}).token;
      if (token) await checkBotIdentity(tx, key, token);
      return writeSetting(tx, key, valuePatch, secretPatch, userId);
    });
  }
  return writeSetting(db, key, valuePatch, secretPatch, userId);
}

async function writeSetting<K extends SettingKey>(
  source: Pick<Db, "select" | "insert">,
  key: K,
  valuePatch: Partial<SettingsMap[K]["value"]>,
  secretPatch: Partial<Record<keyof SettingsMap[K]["secret"], string | undefined>>,
  userId: string | null,
) {
  const current = await getSetting(key, source);
  const value = { ...current.value, ...valuePatch };
  const secret: Record<string, string> = { ...(current.secret as Record<string, string>) };
  for (const [k, v] of Object.entries(secretPatch) as [string, string | undefined][]) {
    if (v === undefined) continue;
    if (v === "") delete secret[k];
    else secret[k] = v;
  }
  const encrypted = Object.keys(secret).length ? encryptSecret(JSON.stringify(secret)) : null;
  await source
    .insert(appSetting)
    .values({ key, value, secret: encrypted, updatedBy: userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: appSetting.key, set: { value, secret: encrypted, updatedBy: userId, updatedAt: new Date() } });
  return { value, secret: secret as SettingsMap[K]["secret"] };
}

export function checkStatus(ok: boolean, message: string): CheckStatus {
  return { ok, message, at: new Date().toISOString() };
}
