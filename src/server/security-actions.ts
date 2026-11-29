"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { and, eq, ne } from "drizzle-orm";
import { db } from "@/db";
import { session } from "@/db/schema";
import { auth } from "@/lib/auth";
import { requireUserForEnrollment as requireUser } from "@/lib/auth/session";
import { setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string };

async function currentSessionId() {
  const s = await auth.api.getSession({ headers: await headers() });
  return s?.session.id ?? null;
}

export async function revokeSession(id: string): Promise<R> {
  const me = await requireUser();
  if (id === (await currentSessionId())) return { ok: false, error: "Это текущее устройство — используйте «Выйти»" };
  await db.delete(session).where(and(eq(session.id, id), eq(session.userId, me.id)));
  await audit(me.id, "session.revoke", "session", id);
  revalidatePath("/settings/security");
  return { ok: true, message: "Устройство отключено" };
}

export async function revokeOtherSessions(): Promise<R> {
  const me = await requireUser();
  const current = await currentSessionId();
  if (!current) return { ok: false, error: "Сессия не найдена" };
  const rows = await db.delete(session).where(and(eq(session.userId, me.id), ne(session.id, current))).returning({ id: session.id });
  await audit(me.id, "session.revoke_others", "session", undefined, { count: rows.length });
  revalidatePath("/settings/security");
  return { ok: true, message: rows.length ? `Отключено устройств: ${rows.length}` : "Других устройств нет" };
}

export async function saveSecurityPolicy(require2fa: boolean): Promise<R> {
  // Reachable while the admin is still enrolling, so the rule can always be switched back off from this page.
  const me = await requireUser();
  if (me.role !== "admin") return { ok: false, error: "Только для администратора" };
  await setSetting("security", { require2fa }, {}, me.id);
  await audit(me.id, "settings.security", "app_setting", "security", { require2fa });
  revalidatePath("/settings/security");
  return { ok: true, message: require2fa ? "Теперь всем сотрудникам нужно включить двухфакторный вход" : "Двухфакторный вход — по желанию" };
}

export async function twoFactorChanged(enabled: boolean): Promise<R> {
  const me = await requireUser();
  await audit(me.id, enabled ? "2fa.enable" : "2fa.disable", "user", me.id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function saveScopePolicy(ownClientsOnly: boolean): Promise<R> {
  const me = await requireUser();
  if (me.role !== "admin") return { ok: false, error: "Только для администратора" };
  await setSetting("security", { ownClientsOnly }, {}, me.id);
  await audit(me.id, "settings.security", "app_setting", "security", { ownClientsOnly });
  revalidatePath("/", "layout");
  return { ok: true, message: ownClientsOnly ? "Менеджеры видят только своих клиентов" : "Менеджеры видят всех клиентов" };
}
