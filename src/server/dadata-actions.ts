"use server";

import { revalidatePath } from "next/cache";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import { checkStatus, getSetting, setSetting } from "@/lib/settings/store";
import { checkDadata, DadataError, findBank, findParty, type BankInfo, type PartyInfo } from "@/lib/integrations/dadata";
import { enrichClientInternal } from "@/server/registry";
import { maskSecret } from "@/lib/secrets";
import { audit, logActivity } from "@/server/activity";

type R<T = undefined> = { ok: boolean; error?: string; message?: string; data?: T };

async function key() {
  return (await getSetting("dadata")).secret.apiKey ?? null;
}

export async function lookupInn(inn: string): Promise<R<PartyInfo>> {
  await requireUser();
  const q = inn.replace(/\D/g, "");
  if (![10, 12, 13, 15].includes(q.length)) return { ok: false, error: "ИНН — 10 или 12 цифр (или ОГРН)" };
  const k = await key();
  if (!k) return { ok: false, error: "DaData не подключён: Настройки → Ключи и домен" };
  try {
    const p = await findParty(q, k);
    return p ? { ok: true, data: p } : { ok: false, error: "По этому ИНН ничего не найдено" };
  } catch (e) {
    return { ok: false, error: e instanceof DadataError ? e.message : "DaData недоступен" };
  }
}

export async function lookupBank(bic: string): Promise<R<BankInfo>> {
  await requireUser();
  const k = await key();
  if (!k) return { ok: false, error: "DaData не подключён" };
  if (!/^\d{9}$/.test(bic.trim())) return { ok: false, error: "БИК — 9 цифр" };
  try {
    const b = await findBank(bic.trim(), k);
    return b ? { ok: true, data: b } : { ok: false, error: "Банк не найден" };
  } catch (e) {
    return { ok: false, error: e instanceof DadataError ? e.message : "DaData недоступен" };
  }
}

export async function refreshClientRegistry(clientId: string): Promise<R> {
  const me = await requireWriter();
  try {
    const r = await enrichClientInternal(clientId, me.id, { overwrite: true });
    if ("skipped" in r) return { ok: false, error: r.skipped === "no key" ? "DaData не подключён" : r.skipped === "no inn" ? "У клиента не указан ИНН" : "В реестре не найден" };
    await logActivity({ clientId, type: "client_updated", summary: "Реквизиты обновлены из реестра", actorId: me.id });
    revalidatePath(`/clients/${clientId}`);
    return { ok: true, message: "Реквизиты обновлены" };
  } catch (e) {
    return { ok: false, error: e instanceof DadataError ? e.message : "DaData недоступен" };
  }
}

// ---------- Settings ----------
export async function saveDadata(_: unknown, form: FormData): Promise<{ ok: boolean; status?: ReturnType<typeof checkStatus>; error?: string; fieldErrors?: Record<string, string>; message?: string }> {
  const me = await requireRole("admin");
  const apiKey = String(form.get("apiKey") ?? "").trim() || undefined;
  const autoEnrich = form.get("autoEnrich") === "on";
  if (apiKey && !/^[0-9a-f]{40}$/i.test(apiKey)) return { ok: false, fieldErrors: { apiKey: "Ключ DaData — 40 символов (0-9, a-f)" } };
  const current = await getSetting("dadata");
  const k = apiKey ?? current.secret.apiKey;
  if (!k) {
    await setSetting("dadata", { autoEnrich }, {}, me.id);
    return { ok: false, fieldErrors: { apiKey: "Вставьте API-ключ" } };
  }
  const r = await checkDadata(k);
  const status = checkStatus(r.ok, r.message);
  await setSetting("dadata", { autoEnrich, lastCheck: status }, { apiKey }, me.id);
  await audit(me.id, "settings.dadata", "app_setting", "dadata", { autoEnrich, key: maskSecret(k) });
  revalidatePath("/settings/integrations");
  return { ok: r.ok, status };
}

export async function removeDadata() {
  const me = await requireRole("admin");
  await setSetting("dadata", { lastCheck: undefined }, { apiKey: "" }, me.id);
  revalidatePath("/settings/integrations");
  return { ok: true, message: "Ключ DaData удалён" };
}
