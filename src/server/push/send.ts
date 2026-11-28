import * as webpush from "web-push";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { pushSubscription } from "@/db/schema";
import { getSetting, setSetting } from "@/lib/settings/store";

export async function vapidKeys() {
  const s = await getSetting("push");
  if (s.value.publicKey && s.secret.privateKey) return { publicKey: s.value.publicKey, privateKey: s.secret.privateKey };
  const keys = webpush.generateVAPIDKeys();
  await setSetting("push", { publicKey: keys.publicKey }, { privateKey: keys.privateKey }, null);
  return keys;
}

/** Send a Web Push to every subscription of the user; drop dead subscriptions. */
export async function sendPush(userId: string, payload: { title: string; body: string; url?: string; tag?: string }) {
  const subs = await db.select().from(pushSubscription).where(eq(pushSubscription.userId, userId));
  if (!subs.length) return 0;
  const keys = await vapidKeys();
  webpush.setVapidDetails((process.env.APP_URL ?? "").startsWith("https://") ? process.env.APP_URL! : "mailto:admin@ryurik.local", keys.publicKey, keys.privateKey);
  let sent = 0;
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.delete(pushSubscription).where(eq(pushSubscription.id, s.id));
    }
  }
  return sent;
}
