import { statfs } from "node:fs/promises";
import IORedis from "ioredis";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailSyncState, telegramAccount, user } from "@/db/schema";
import { QUEUE, allQueues, redisConnection } from "@/lib/queue";
import { getSetting } from "@/lib/settings/store";
import { httpFetch } from "@/lib/integrations/http";
import { escHtml } from "@/lib/html";
import { filesDir, storageAvailable } from "@/server/documents/storage";
import { HEARTBEAT_KEY } from "./heartbeat";

export type AlertCheck = { id: string; ok: boolean; title: string; detail: string };

const STATE_KEY = `ryurik:${QUEUE}:alerts:state`;
const LOG_KEY = `ryurik:${QUEUE}:alerts:log`;
const REPEAT_MS = 12 * 3_600_000;
const hours = (iso?: string | Date | null) => (iso ? (Date.now() - new Date(iso).getTime()) / 3_600_000 : Infinity);

/** Everything the watchdog looks at. Each check is independent: one failure never hides another. */
export async function runChecks(redis: IORedis): Promise<AlertCheck[]> {
  const cfg = (await getSetting("alerts")).value;
  const out: AlertCheck[] = [];
  const add = (id: string, ok: boolean, title: string, detail: string) => out.push({ id, ok, title, detail });

  const hb = await redis.get(HEARTBEAT_KEY).catch(() => null);
  const beatAt = hb ? (JSON.parse(hb) as { at: string }).at : null;
  const beatMin = hours(beatAt) * 60;
  add("worker", beatMin < cfg.workerDownMin, "Фоновые задачи остановились",
    beatAt ? `Воркер молчит ${Math.round(beatMin)} мин. Почта, напоминания и бот не работают. Проверьте: systemctl --user status ryurik-worker` : "Воркер ни разу не отметился");

  const appUrl = process.env.WATCHDOG_APP_URL ?? "http://127.0.0.1:3000/login";
  const appOk = await httpFetch(appUrl, {}, { timeoutMs: 10_000 }).then((r) => r.status < 500).catch(() => false);
  add("app", appOk, "Приложение не отвечает", `Страница ${appUrl} недоступна. Проверьте: systemctl --user status ryurik-app`);

  const backup = (await getSetting("backup")).value;
  if (backup.enabled) {
    const last = backup.lastRun;
    const fresh = !!last && hours(last.at) < cfg.backupMaxAgeHours;
    add("backup", !!last?.ok && fresh, "Резервная копия не создана",
      !last ? "Копий ещё не было" : !last.ok ? last.message : `Последняя копия ${Math.round(hours(last.at))} ч назад`);
  }
  const off = (await getSetting("offsite")).value;
  if (off.enabled) {
    const last = off.lastRun;
    add("offsite", !!last?.ok && hours(last.at) < cfg.backupMaxAgeHours + 6, "Копия вне ноутбука не отправлена",
      !last ? "Внешняя копия ещё не отправлялась" : !last.ok ? last.message : `Последняя отправка ${Math.round(hours(last.at))} ч назад`);
  }

  const states = await db.select({ email: mailAccount.email, folder: mailSyncState.folder, syncedAt: mailSyncState.syncedAt, error: mailSyncState.error })
    .from(mailSyncState).innerJoin(mailAccount, eq(mailAccount.id, mailSyncState.accountId))
    .where(eq(mailAccount.isActive, true));
  const byAccount = new Map<string, { syncedAt: Date | null; error: string | null }>();
  for (const s of states) {
    const prev = byAccount.get(s.email);
    // Freshness comes from INBOX (or the first folder seen); an error in any folder is reported.
    const syncedAt = s.folder.toUpperCase() === "INBOX" || !prev ? s.syncedAt : prev.syncedAt;
    byAccount.set(s.email, { syncedAt, error: prev?.error ?? s.error ?? null });
  }
  for (const [email, s] of byAccount) {
    const lag = hours(s.syncedAt);
    add(`mail:${email}`, lag < cfg.mailLagHours && !s.error, `Почта ${email} не синхронизируется`,
      s.error ? s.error.slice(0, 300) : `Последняя синхронизация ${Number.isFinite(lag) ? `${Math.round(lag)} ч назад` : "не было"}`);
  }

  add("storage", storageAvailable(), "Хранилище файлов недоступно", `Папка ${filesDir()} не подключена: файлы не открываются и не принимаются, копии не делаются.`);

  for (const [id, path] of [["disk", filesDir()]] as const) {
    const fs = await statfs(path).catch(() => null);
    if (!fs) continue;
    const pct = (Number(fs.bavail) / Number(fs.blocks)) * 100;
    add(id, pct >= cfg.diskMinPct, "Мало места на диске", `Свободно ${pct.toFixed(1)}% (${(Number(fs.bavail) * Number(fs.bsize) / 1e9).toFixed(1)} ГБ)`);
  }

  const failed = (await Promise.all(allQueues().map((q) => q.getJobCountByTypes("failed").catch(() => 0)))).reduce((a, b) => a + b, 0);
  add("jobs", failed <= cfg.failedJobsMax, "Много ошибок фоновых задач", `Задач с ошибкой: ${failed}. Подробности — Настройки → Состояние`);

  // Keys: re-checked at most once an hour (cheap metadata calls, no tokens).
  const keysAt = await redis.get(`${STATE_KEY}:keys-at`);
  if (!keysAt || Date.now() - Number(keysAt) > 3_600_000) {
    await redis.set(`${STATE_KEY}:keys-at`, String(Date.now()));
    const ai = await getSetting("ai");
    if (ai.value.enabled && ai.secret.apiKey) {
      const { checkAnthropic } = await import("@/lib/integrations/anthropic");
      const r = await checkAnthropic(ai.secret.apiKey, ai.value.model, ai.value.proxyUrl);
      await redis.set(`${STATE_KEY}:ai`, JSON.stringify(r));
    } else await redis.del(`${STATE_KEY}:ai`);
    const tg = await getSetting("telegram");
    if (tg.secret.token) {
      const { checkTelegram } = await import("@/lib/integrations/telegram");
      const r = await checkTelegram(tg.secret.token, tg.value.proxyUrl);
      await redis.set(`${STATE_KEY}:tg`, JSON.stringify(r));
    } else await redis.del(`${STATE_KEY}:tg`);
  }
  for (const [id, title] of [["ai", "Ключ Claude не работает"], ["tg", "Токен Telegram-бота не работает"]] as const) {
    const raw = await redis.get(`${STATE_KEY}:${id}`);
    if (raw) {
      const r = JSON.parse(raw) as { ok: boolean; message: string };
      add(id, r.ok, title, r.message);
    }
  }
  return out;
}

async function adminRecipients() {
  return db.select({ id: user.id, chatId: telegramAccount.chatId })
    .from(user).leftJoin(telegramAccount, eq(telegramAccount.userId, user.id))
    .where(and(eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))));
}

/** Direct Bot API call: works from any process, even when the worker (which runs the bot) is down. */
async function telegramSend(chatIds: number[], html: string) {
  const tg = await getSetting("telegram");
  if (!tg.secret.token || !chatIds.length) return 0;
  const root = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
  let n = 0;
  for (const chat_id of chatIds) {
    const r = await httpFetch(`${root}/bot${tg.secret.token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id, text: html, parse_mode: "HTML", link_preview_options: { is_disabled: true } }),
    }, { proxyUrl: tg.value.proxyUrl }).catch(() => null);
    if (r?.ok) n++;
  }
  return n;
}

/** Bot token and admin chats for the out-of-band channel (see alert-fallback.ts); null when alerts by Telegram are off. */
export async function alertContact() {
  const cfg = (await getSetting("alerts")).value;
  if (!cfg.enabled || !cfg.telegram) return null;
  const tg = await getSetting("telegram");
  const chatIds = (await adminRecipients()).map((r) => r.chatId).filter((c): c is number => c != null);
  return tg.secret.token ? { token: tg.secret.token, proxyUrl: tg.value.proxyUrl ?? null, chatIds } : null;
}

export async function deliverAlert(title: string, detail: string, opts: { recovered?: boolean } = {}) {
  const cfg = (await getSetting("alerts")).value;
  const to = await adminRecipients();
  const icon = opts.recovered ? "✅" : "🚨";
  let sent = 0;
  if (cfg.telegram) sent += await telegramSend(to.map((r) => r.chatId).filter((c): c is number => c != null), `${icon} <b>${escHtml(title)}</b>\n${escHtml(detail)}`);
  if (cfg.push) {
    const { sendPush } = await import("@/server/push/send");
    for (const r of to) sent += await sendPush(r.id, { title: `${icon} ${title}`, body: detail.slice(0, 300), url: "/settings/system", tag: "alert" }).catch(() => 0);
  }
  return sent;
}

type State = Record<string, { failing: boolean; since: string; sentAt?: string; title: string }>;
export type AlertLogEntry = { at: string; id: string; title: string; detail: string; recovered: boolean; sent: number };

/** Compare with the previous run: alert on new failures (repeat every 12 h), tell when a problem is gone. */
export async function alertsTick() {
  const cfg = (await getSetting("alerts")).value;
  const redis = new IORedis(redisConnection());
  // One check at a time (timer and «Проверить сейчас» may overlap) — otherwise an alert can go out twice.
  const locked = await redis.set(`${STATE_KEY}:lock`, "1", "EX", 120, "NX");
  if (!locked) {
    const last = await redis.get(`${STATE_KEY}:last`);
    redis.disconnect();
    return { checks: last ? (JSON.parse(last) as { checks: AlertCheck[] }).checks : [], sent: 0 };
  }
  try {
    const checks = await runChecks(redis);
    await redis.set(`${STATE_KEY}:last`, JSON.stringify({ at: new Date().toISOString(), checks }));
    if (!cfg.enabled) return { checks, sent: 0 };
    const state = JSON.parse((await redis.get(STATE_KEY)) ?? "{}") as State;
    const now = new Date().toISOString();
    let sent = 0;
    for (const c of checks) {
      const prev = state[c.id];
      if (!c.ok) {
        const due = !prev?.failing || !prev.sentAt || Date.now() - new Date(prev.sentAt).getTime() > REPEAT_MS;
        state[c.id] = { failing: true, since: prev?.failing ? prev.since : now, sentAt: prev?.sentAt, title: c.title };
        if (due) {
          const n = await deliverAlert(c.title, c.detail);
          state[c.id].sentAt = now;
          sent += n;
          await log(redis, { at: now, id: c.id, title: c.title, detail: c.detail, recovered: false, sent: n });
        }
      } else if (prev?.failing) {
        const n = prev.sentAt ? await deliverAlert(`Снова в порядке: ${prev.title.toLowerCase()}`, c.detail.slice(0, 200), { recovered: true }) : 0;
        await log(redis, { at: now, id: c.id, title: prev.title, detail: "Восстановлено", recovered: true, sent: n });
        delete state[c.id];
        sent += n;
      }
    }
    // Checks that no longer exist (e.g. removed mailbox) are forgotten silently.
    for (const id of Object.keys(state)) if (!checks.some((c) => c.id === id)) delete state[id];
    await redis.set(STATE_KEY, JSON.stringify(state));
    return { checks, sent };
  } finally {
    await redis.del(`${STATE_KEY}:lock`).catch(() => undefined);
    redis.disconnect();
  }
}

async function log(redis: IORedis, e: AlertLogEntry) {
  await redis.lpush(LOG_KEY, JSON.stringify(e));
  await redis.ltrim(LOG_KEY, 0, 49);
}

export async function alertsOverview() {
  const redis = new IORedis(redisConnection());
  try {
    const [last, logs] = await Promise.all([redis.get(`${STATE_KEY}:last`), redis.lrange(LOG_KEY, 0, 19)]);
    return {
      last: last ? (JSON.parse(last) as { at: string; checks: AlertCheck[] }) : null,
      log: logs.map((l) => JSON.parse(l) as AlertLogEntry),
    };
  } finally {
    redis.disconnect();
  }
}

export async function adminsWithoutChannel() {
  const rows = await adminRecipients();
  const ids = rows.filter((r) => r.chatId == null).map((r) => r.id);
  if (!ids.length) return [];
  return db.select({ name: user.name }).from(user).where(inArray(user.id, ids));
}
