"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { and, eq, or, isNull } from "drizzle-orm";
import { auth } from "@/lib/auth";
import { requireRole, requireUser } from "@/lib/auth/session";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import {
  canRemoveAdmin, changePasswordSchema, createUserSchema, generatePassword, nameSchema, roleSchema,
  toFieldErrors, type FieldErrors,
} from "@/lib/validation/users";

export type ActionResult<T = undefined> =
  | { ok: true; message?: string; data?: T }
  | { ok: false; error?: string; fieldErrors?: FieldErrors };

function apiError(e: unknown, fallback: string): string {
  const msg = (e as { body?: { message?: string }; message?: string })?.body?.message ?? (e as Error)?.message;
  if (msg && /already exists|already in use/i.test(msg)) return "Пользователь с таким email уже есть";
  if (msg && /invalid password/i.test(msg)) return "Текущий пароль неверный";
  return fallback;
}

async function activeAdminIds(): Promise<string[]> {
  const rows = await db
    .select({ id: userTable.id })
    .from(userTable)
    .where(and(eq(userTable.role, "admin"), or(eq(userTable.banned, false), isNull(userTable.banned))));
  return rows.map((r) => r.id);
}

// ---------- Profile ----------
export async function updateProfileName(_: unknown, form: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = nameSchema.safeParse(form.get("name"));
  if (!parsed.success) return { ok: false, fieldErrors: { name: parsed.error.issues[0].message } };
  await auth.api.updateUser({ headers: await headers(), body: { name: parsed.data } });
  revalidatePath("/", "layout");
  return { ok: true, message: "Имя сохранено" };
}

export async function changeOwnPassword(_: unknown, form: FormData): Promise<ActionResult> {
  await requireUser();
  const parsed = changePasswordSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  try {
    await auth.api.changePassword({
      headers: await headers(),
      body: { currentPassword: parsed.data.currentPassword, newPassword: parsed.data.newPassword, revokeOtherSessions: true },
    });
  } catch (e) {
    return { ok: false, fieldErrors: { currentPassword: apiError(e, "Не удалось сменить пароль") } };
  }
  return { ok: true, message: "Пароль изменён. Другие устройства вышли из аккаунта." };
}

// ---------- Users (admin) ----------
export async function createUser(_: unknown, form: FormData): Promise<ActionResult<{ password: string }>> {
  await requireRole("admin");
  const raw = Object.fromEntries(form);
  const password = typeof raw.password === "string" && raw.password ? raw.password : generatePassword();
  const parsed = createUserSchema.safeParse({ ...raw, password });
  if (!parsed.success) return { ok: false, fieldErrors: toFieldErrors(parsed.error) };
  try {
    await auth.api.createUser({ headers: await headers(), body: parsed.data });
  } catch (e) {
    return { ok: false, fieldErrors: { email: apiError(e, "Не удалось создать пользователя") } };
  }
  revalidatePath("/settings/users");
  return { ok: true, message: "Пользователь создан", data: { password } };
}

export async function setUserRole(userId: string, role: string): Promise<ActionResult> {
  const me = await requireRole("admin");
  const parsed = roleSchema.safeParse(role);
  if (!parsed.success) return { ok: false, error: "Неизвестная роль" };
  if (parsed.data !== "admin" && !canRemoveAdmin(await activeAdminIds(), userId)) {
    return { ok: false, error: "Нельзя понизить последнего администратора" };
  }
  await auth.api.setRole({ headers: await headers(), body: { userId, role: parsed.data } });
  revalidatePath("/settings/users");
  if (userId === me.id && parsed.data !== "admin") revalidatePath("/", "layout");
  return { ok: true, message: "Роль изменена" };
}

export async function setUserActive(userId: string, active: boolean): Promise<ActionResult> {
  const me = await requireRole("admin");
  const h = await headers();
  if (!active) {
    if (userId === me.id) return { ok: false, error: "Нельзя отключить себя" };
    const [target] = await db.select({ role: userTable.role }).from(userTable).where(eq(userTable.id, userId));
    if (target?.role === "admin" && !canRemoveAdmin(await activeAdminIds(), userId)) {
      return { ok: false, error: "Нельзя отключить последнего администратора" };
    }
    await auth.api.banUser({ headers: h, body: { userId, banReason: "Отключён администратором" } });
  } else {
    await auth.api.unbanUser({ headers: h, body: { userId } });
  }
  revalidatePath("/settings/users");
  return { ok: true, message: active ? "Пользователь включён" : "Пользователь отключён" };
}

export async function resetUserPassword(userId: string): Promise<ActionResult<{ password: string }>> {
  await requireRole("admin");
  const password = generatePassword();
  const h = await headers();
  await auth.api.setUserPassword({ headers: h, body: { userId, newPassword: password } });
  await auth.api.revokeUserSessions({ headers: h, body: { userId } });
  return { ok: true, message: "Пароль сброшен", data: { password } };
}
