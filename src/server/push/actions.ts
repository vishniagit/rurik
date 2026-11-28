"use server";

import { and, eq } from "drizzle-orm";
import { headers } from "next/headers";
import { z } from "zod";
import { db } from "@/db";
import { pushSubscription } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { sendPush, vapidKeys } from "./send";

export async function pushPublicKey() {
  await requireUser();
  return (await vapidKeys()).publicKey;
}

const subSchema = z.object({ endpoint: z.url(), keys: z.object({ p256dh: z.string().min(10), auth: z.string().min(8) }) });

export async function savePushSubscription(sub: unknown) {
  const me = await requireUser();
  const parsed = subSchema.safeParse(sub);
  if (!parsed.success) return { ok: false, error: "Неверная подписка" };
  const ua = (await headers()).get("user-agent")?.slice(0, 200) ?? null;
  await db.insert(pushSubscription).values({ userId: me.id, endpoint: parsed.data.endpoint, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth, userAgent: ua })
    .onConflictDoUpdate({ target: pushSubscription.endpoint, set: { userId: me.id, p256dh: parsed.data.keys.p256dh, auth: parsed.data.keys.auth } });
  await sendPush(me.id, { title: "Рюрик", body: "Уведомления на этом устройстве включены ✅", url: "/dashboard" });
  return { ok: true, message: "Уведомления включены" };
}

export async function removePushSubscription(endpoint: string) {
  const me = await requireUser();
  await db.delete(pushSubscription).where(and(eq(pushSubscription.userId, me.id), eq(pushSubscription.endpoint, endpoint)));
  return { ok: true, message: "Уведомления на этом устройстве выключены" };
}
