"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { BotTokenConflict, checkStatus, getSetting, setSetting, type CheckStatus } from "@/lib/settings/store";
import { checkAnthropic } from "@/lib/integrations/anthropic";
import { checkTelegram } from "@/lib/integrations/telegram";
import { applyCaddy, checkHttps, ensureDnsRecord, switchAppUrl } from "@/lib/integrations/domain";
import { aiFormSchema, domainFormSchema, telegramFormSchema } from "@/lib/validation/integrations";
import { toFieldErrors, type FieldErrors } from "@/lib/validation/users";

export type IntegrationResult = { ok: boolean; status?: CheckStatus; error?: string; fieldErrors?: FieldErrors; message?: string };

const PATH = "/settings/integrations";

// ---------- Claude (Anthropic) ----------
export async function saveAi(_: unknown, form: FormData): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  const parsed = aiFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  const { apiKey, model, proxyUrl } = parsed.data;
  const current = await getSetting("ai");
  const key = apiKey ?? current.secret.apiKey;
  if (!key) return { ok: false, fieldErrors: { apiKey: "Вставьте ключ API" } };
  const r = await checkAnthropic(key, model, proxyUrl);
  const status = checkStatus(r.ok, r.message);
  await setSetting("ai", { model, proxyUrl: proxyUrl ?? "", lastCheck: status }, { apiKey }, me.id);
  revalidatePath(PATH);
  return { ok: r.ok, status };
}

export async function removeAiKey(): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  await setSetting("ai", { lastCheck: undefined }, { apiKey: "" }, me.id);
  revalidatePath(PATH);
  return { ok: true, message: "Ключ удалён" };
}

// ---------- Telegram ----------
export async function saveTelegram(_: unknown, form: FormData): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  const parsed = telegramFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  const { token, proxyUrl } = parsed.data;
  const current = await getSetting("telegram");
  const t = token ?? current.secret.token;
  if (!t) return { ok: false, fieldErrors: { token: "Вставьте токен бота" } };
  const clients = await getSetting("clientBot");
  if (t === clients.secret.token) return { ok: false, fieldErrors: { token: "Этот бот уже принимает обращения клиентов. Для сотрудников нужен отдельный бот." } };
  const r = await checkTelegram(t, proxyUrl, true);
  if (!r.ok) return { ok: false, status: checkStatus(false, r.message + " Настройки не изменены.") };
  const status = checkStatus(r.ok, r.message);
  try {
    await setSetting(
      "telegram",
      { proxyUrl: proxyUrl ?? "", lastCheck: status, botUsername: r.username, botName: r.name },
      { token },
      me.id,
    );
  } catch (e) {
    if (e instanceof BotTokenConflict) return { ok:false, fieldErrors:{token:e.message} };
    throw e;
  }
  revalidatePath(PATH);
  revalidatePath("/settings/telegram");
  revalidatePath("/settings");
  return { ok: r.ok, status };
}

export async function removeTelegram(): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  await setSetting("telegram", { botUsername: undefined, botName: undefined, lastCheck: undefined }, { token: "" }, me.id);
  revalidatePath(PATH);
  return { ok: true, message: "Бот отключён" };
}

// ---------- Domain & HTTPS ----------
export async function saveDomain(_: unknown, form: FormData): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  const parsed = domainFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  const { domain, cloudflareToken } = parsed.data;
  const current = await getSetting("domain");
  const token = cloudflareToken ?? current.secret.cloudflareToken;
  if (!token) return { ok: false, fieldErrors: { cloudflareToken: "Вставьте API-токен Cloudflare" } };
  const ip = current.value.targetIp ?? "10.77.0.14";

  const dns = await ensureDnsRecord(token, domain, ip);
  if (!dns.ok) {
    const status = checkStatus(false, dns.message);
    await setSetting("domain", { domain, lastCheck: status }, { cloudflareToken }, me.id);
    revalidatePath(PATH);
    return { ok: false, status };
  }
  const caddy = await applyCaddy(domain, token);
  const status = checkStatus(caddy.ok, `${dns.message} ${caddy.message}`);
  await setSetting(
    "domain",
    { domain, zoneName: dns.zoneName, recordId: dns.recordId, lastCheck: status, appliedAt: caddy.ok ? new Date().toISOString() : current.value.appliedAt },
    { cloudflareToken },
    me.id,
  );
  revalidatePath(PATH);
  return { ok: caddy.ok, status };
}

export async function checkDomainHttps(): Promise<IntegrationResult> {
  const me = await requireRole("admin");
  const { value } = await getSetting("domain");
  if (!value.domain) return { ok: false, error: "Сначала сохраните домен" };
  const r = await checkHttps(value.domain);
  const status = checkStatus(r.ok, r.message);
  await setSetting("domain", { lastCheck: status }, {}, me.id);
  revalidatePath(PATH);
  return { ok: r.ok, status };
}

export async function switchToHttps(): Promise<IntegrationResult> {
  await requireRole("admin");
  const { value } = await getSetting("domain");
  if (!value.domain) return { ok: false, error: "Сначала сохраните домен" };
  const r = await checkHttps(value.domain);
  if (!r.ok) return { ok: false, error: r.message };
  await switchAppUrl(value.domain);
  return { ok: true, message: `Приложение перезапускается. Через несколько секунд откройте https://${value.domain}` };
}
