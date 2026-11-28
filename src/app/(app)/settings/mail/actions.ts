"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, user } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { decryptSecret, encryptSecret } from "@/lib/secrets";
import { checkMail, type MailCheck } from "@/lib/integrations/mail";
import { mailFormSchema, type MailForm } from "@/lib/validation/integrations";
import { toFieldErrors, type FieldErrors } from "@/lib/validation/users";

export type MailActionResult = { ok: boolean; check?: MailCheck; error?: string; fieldErrors?: FieldErrors; message?: string };

const PATH = "/settings/mail";

async function resolvePassword(data: MailForm): Promise<string | undefined> {
  if (data.password) return data.password;
  if (!data.id) return undefined;
  const [row] = await db.select({ p: mailAccount.passwordEnc }).from(mailAccount).where(eq(mailAccount.id, data.id));
  return row ? decryptSecret(row.p) : undefined;
}

async function parse(form: FormData) {
  const parsed = mailFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: toFieldErrors(parsed.error) } as const;
  const data = parsed.data;
  const password = await resolvePassword(data);
  if (!password) return { error: { password: "Введите пароль приложения" } } as const;
  if (data.ownerUserId) {
    const [owner] = await db.select({ id: user.id }).from(user).where(eq(user.id, data.ownerUserId));
    if (!owner) return { error: { ownerUserId: "Пользователь не найден" } } as const;
  }
  return { data, password, username: data.username ?? data.email } as const;
}

export async function testMailAccount(_: unknown, form: FormData): Promise<MailActionResult> {
  await requireRole("admin");
  const p = await parse(form);
  if ("error" in p) return { ok: false, fieldErrors: p.error };
  const check = await checkMail({ ...p.data, username: p.username, password: p.password });
  return { ok: check.imap.ok && check.smtp.ok, check };
}

export async function saveMailAccount(_: unknown, form: FormData): Promise<MailActionResult> {
  const me = await requireRole("admin");
  const p = await parse(form);
  if ("error" in p) return { ok: false, fieldErrors: p.error };
  const { data, password, username } = p;
  const check = await checkMail({ ...data, username, password });
  const ok = check.imap.ok && check.smtp.ok;
  const row = {
    email: data.email,
    displayName: data.displayName ?? null,
    provider: data.provider,
    username,
    passwordEnc: encryptSecret(password),
    imapHost: data.imapHost, imapPort: data.imapPort, imapSecure: data.imapSecure,
    smtpHost: data.smtpHost, smtpPort: data.smtpPort, smtpSecure: data.smtpSecure,
    ownerUserId: data.ownerUserId ?? null,
    syncDays: data.syncDays,
    saveAttachments: data.saveAttachments,
    signature: data.signature ?? null,
    lastCheckAt: new Date(),
    lastCheckOk: ok,
    lastCheckMessage: `${check.imap.message} ${check.smtp.message}`,
  };
  try {
    if (data.id) await db.update(mailAccount).set(row).where(eq(mailAccount.id, data.id));
    else await db.insert(mailAccount).values({ ...row, createdBy: me.id });
  } catch (e) {
    if (/unique|duplicate/i.test(String((e as Error).message) + String((e as { cause?: unknown }).cause))) {
      return { ok: false, fieldErrors: { email: "Этот ящик уже подключён" } };
    }
    throw e;
  }
  revalidatePath(PATH);
  if (ok) {
    const { enqueue } = await import("@/lib/queue");
    await enqueue("mail.sync", {}, { jobId: `mail-sync-after-save-${Date.now()}` }).catch(() => undefined);
  }
  return { ok, check, message: ok ? "Ящик подключён — загружаем письма" : "Ящик сохранён, но проверка не прошла" };
}

export async function setMailAccountActive(id: string, active: boolean): Promise<MailActionResult> {
  await requireRole("admin");
  await db.update(mailAccount).set({ isActive: active }).where(eq(mailAccount.id, id));
  revalidatePath(PATH);
  return { ok: true, message: active ? "Ящик включён" : "Ящик приостановлен" };
}

export async function deleteMailAccount(id: string): Promise<MailActionResult> {
  await requireRole("admin");
  await db.delete(mailAccount).where(eq(mailAccount.id, id));
  revalidatePath(PATH);
  return { ok: true, message: "Ящик удалён" };
}

export async function recheckMailAccount(id: string): Promise<MailActionResult> {
  await requireRole("admin");
  const [a] = await db.select().from(mailAccount).where(eq(mailAccount.id, id));
  if (!a) return { ok: false, error: "Ящик не найден" };
  const check = await checkMail({ ...a, password: decryptSecret(a.passwordEnc) });
  const ok = check.imap.ok && check.smtp.ok;
  await db
    .update(mailAccount)
    .set({ lastCheckAt: new Date(), lastCheckOk: ok, lastCheckMessage: `${check.imap.message} ${check.smtp.message}` })
    .where(eq(mailAccount.id, id));
  revalidatePath(PATH);
  return { ok, check };
}
