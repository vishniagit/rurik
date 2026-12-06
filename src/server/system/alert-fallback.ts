import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import { httpFetch } from "@/lib/integrations/http";
import { escHtml } from "@/lib/html";

/**
 * Alerts when Postgres or Redis themselves are down. The normal path reads the bot token and admin chats from the
 * database, so it cannot speak then. After each good watchdog run we keep what is needed in .data/ (token encrypted
 * with APP_ENCRYPTION_KEY, file mode 600) and use it only when the database or Redis does not answer.
 */
const DIR = join(/* turbopackIgnore: true */ process.cwd(), ".data");
const CONTACT = join(/* turbopackIgnore: true */ DIR, "alert-fallback.json");
const STATE = join(/* turbopackIgnore: true */ DIR, "alert-fallback-state.json");
const REPEAT_MS = 12 * 3_600_000;

type Contact = { token: string; proxyUrl?: string | null; chatIds: number[] };
type State = { failingSince: string; sentAt?: string };

async function readJson<T>(path: string): Promise<T | null> {
  try { return JSON.parse(await readFile(path, "utf8")) as T; } catch { return null; }
}
async function writePrivate(path: string, data: unknown) {
  await mkdir(DIR, { recursive: true, mode: 0o700 });
  await writeFile(path, JSON.stringify(data), { mode: 0o600 });
  await chmod(path, 0o600);
}

/** Called after a good run; `null` removes the copy (alerts or Telegram switched off, no token). */
export async function rememberContact(c: Contact | null) {
  if (!c || !c.token || !c.chatIds.length) return rm(CONTACT, { force: true });
  await writePrivate(CONTACT, { token: encryptSecret(c.token), proxyUrl: c.proxyUrl ?? null, chatIds: c.chatIds });
}

async function send(text: string) {
  const saved = await readJson<{ token: string; proxyUrl?: string | null; chatIds: number[] }>(CONTACT);
  if (!saved) return 0;
  const token = decryptSecret(saved.token);
  const root = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
  let n = 0;
  for (const chat_id of saved.chatIds) {
    const r = await httpFetch(`${root}/bot${token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id, text, parse_mode: "HTML" }),
    }, { proxyUrl: saved.proxyUrl, timeoutMs: 15_000 }).catch(() => null);
    if (r?.ok) n++;
  }
  return n;
}

/** The watchdog could not reach the database or Redis: alert (again every 12 h while it lasts). */
export async function infrastructureDown(error: string) {
  const state = await readJson<State>(STATE);
  const now = new Date();
  if (state?.sentAt && now.getTime() - new Date(state.sentAt).getTime() < REPEAT_MS) return 0;
  const n = await send(`🚨 <b>Рюрик: база данных или Redis не отвечают</b>\nСайт и фоновые задачи не работают.\n<code>${escHtml(error.slice(0, 300))}</code>\nПроверьте: docker ps; systemctl --user status ryurik-app`);
  await writePrivate(STATE, { failingSince: state?.failingSince ?? now.toISOString(), sentAt: n ? now.toISOString() : state?.sentAt });
  return n;
}

/** A good run after an outage: say it is over and forget the outage. */
export async function infrastructureUp() {
  const state = await readJson<State>(STATE);
  if (!state) return 0;
  await rm(STATE, { force: true });
  return state.sentAt ? send("✅ <b>Рюрик: база данных и Redis снова отвечают</b>") : 0;
}
