import { z } from "zod";

export const roleSchema = z.enum(["admin", "manager", "observer"], { message: "Выберите роль" });

export const passwordSchema = z
  .string()
  .min(10, "Пароль — не короче 10 символов")
  .max(128, "Пароль — не длиннее 128 символов");

export const nameSchema = z.string().trim().min(2, "Укажите имя").max(80, "Слишком длинное имя");

export const createUserSchema = z.object({
  name: nameSchema,
  email: z.string().trim().toLowerCase().pipe(z.email("Некорректный email")),
  role: roleSchema,
  password: passwordSchema,
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Введите текущий пароль"),
    newPassword: passwordSchema,
    confirm: z.string(),
  })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Пароли не совпадают" })
  .refine((v) => v.newPassword !== v.currentPassword, { path: ["newPassword"], message: "Новый пароль совпадает с текущим" });

export type FieldErrors = Record<string, string>;

export function toFieldErrors(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "_");
    out[key] ??= issue.message;
  }
  return out;
}

/** Can `targetId` lose admin rights (demotion or deactivation) without leaving zero active admins? */
export function canRemoveAdmin(activeAdminIds: string[], targetId: string): boolean {
  return activeAdminIds.some((id) => id !== targetId);
}

export function generatePassword(length = 14): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}
