import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { notification, telegramAccount, user, type TelegramPrefs } from "@/db/schema";
import { enqueue } from "@/lib/queue";

export function appLink(path: string) {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return base ? `${base}${path}` : path;
}

/** Inline buttons under a Telegram message; `data` is handled by the bot (≤ 64 bytes). */
export type TgButton = { text: string; data: string };

const decode = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

/**
 * Tell people something: into their in-app feed (always), and by push and Telegram if they enabled `pref`.
 * `text` is Telegram HTML; its first line becomes the title elsewhere.
 */
export async function notifyUsers(userIds: (string | null | undefined)[], pref: keyof Omit<TelegramPrefs, "digestHour">, text: string, path?: string, buttons?: TgButton[]) {
  let ids = [...new Set(userIds.filter(Boolean) as string[])];
  if (!ids.length) return 0;
  // Switched-off accounts get nothing, even if their Telegram or device is still linked.
  const active = await db.select({ id: user.id }).from(user).where(and(inArray(user.id, ids), or(eq(user.banned, false), isNull(user.banned))));
  ids = active.map((a) => a.id);
  if (!ids.length) return 0;
  {
    const [head, ...more] = decode(text.replace(/<[^>]+>/g, "")).split("\n");
    await db.insert(notification).values(ids.map((userId) => ({ userId, kind: pref, title: head.slice(0, 200), body: more.join("\n").slice(0, 600) || null, url: path ?? null })))
      .catch((e) => console.error("notification feed insert failed", (e as Error).message));
  }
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
    await enqueue("telegram.notify", { userId: a.userId, text, url: path ? appLink(path) : undefined, buttons }).catch(() => undefined);
    n++;
  }
  return n;
}

export async function adminIds() {
  const rows = await db.select({ id: user.id }).from(user).where(and(eq(user.role, "admin"), or(eq(user.banned, false), isNull(user.banned))));
  return rows.map((r) => r.id);
}
