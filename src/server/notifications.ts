"use server";

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { notification } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";

export type NotificationRow = { id: string; title: string; body: string | null; url: string | null; read: boolean; createdAt: string };

export async function unreadNotifications() {
  const me = await requireUser();
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(notification).where(and(eq(notification.userId, me.id), isNull(notification.readAt)));
  return r?.n ?? 0;
}

export async function listNotifications(): Promise<NotificationRow[]> {
  const me = await requireUser();
  const rows = await db.select().from(notification).where(eq(notification.userId, me.id)).orderBy(desc(notification.createdAt)).limit(30);
  return rows.map((r) => ({ id: r.id, title: r.title, body: r.body, url: r.url, read: !!r.readAt, createdAt: r.createdAt.toISOString() }));
}

/** Mark some (or, without ids, all) of my notifications read. */
export async function readNotifications(ids?: string[]) {
  const me = await requireUser();
  const parsed = z.array(z.uuid()).max(100).optional().parse(ids);
  await db.update(notification).set({ readAt: new Date() })
    .where(and(eq(notification.userId, me.id), isNull(notification.readAt), parsed ? inArray(notification.id, parsed) : undefined));
  return { ok: true };
}
