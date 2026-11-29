import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, user, type TelegramPrefs } from "@/db/schema";
import { enqueue } from "@/lib/queue";

export function appLink(path: string) {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return base ? `${base}${path}` : path;
}

/** Queue a Telegram message to every listed user who linked Telegram and enabled `pref`. */
export async function notifyUsers(userIds: (string | null | undefined)[], pref: keyof Omit<TelegramPrefs, "digestHour">, text: string, path?: string) {
  const ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return 0;
  const accounts = await db.select({ userId: telegramAccount.userId, prefs: telegramAccount.prefs }).from(telegramAccount).where(inArray(telegramAccount.userId, ids));
  // Web Push to every device that subscribed (same per-user preferences as Telegram).
  const { sendPush } = await import("@/server/push/send");
  const plain = text.replace(/<[^>]+>/g, "");
  const [title, ...rest] = plain.split("\n");
  for (const id of ids) {
    const prefs = accounts.find((a) => a.userId === id)?.prefs;
    if (prefs && prefs[pref] === false) continue;
    await sendPush(id, { title: title.slice(0, 120), body: rest.join("\n").slice(0, 300), url: path, tag: pref }).catch(() => undefined);
  }
  let n = 0;
  for (const a of accounts) {
    if (a.prefs[pref] === false) continue;
    await enqueue("telegram.notify", { userId: a.userId, text, url: path ? appLink(path) : undefined }).catch(() => undefined);
    n++;
  }
  return n;
}

export async function adminIds() {
  const rows = await db.select({ id: user.id }).from(user).where(and(eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))));
  return rows.map((r) => r.id);
}
