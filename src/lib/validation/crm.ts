import { z } from "zod";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v);
const opt = (max = 500) => z.preprocess(blank, z.string().max(max).optional());
const optEmail = z.preprocess(blank, z.email("Некорректный email").optional());
const list = z.preprocess(
  (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim().replace(/^@/, "").toLowerCase()).filter(Boolean) : v ?? []),
  z.array(z.string().max(60)).max(30),
);
const tagList = z.preprocess(
  (v) => (typeof v === "string" ? [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))] : v ?? []),
  z.array(z.string().max(40)).max(20),
);

export const innSchema = z.preprocess(
  blank,
  z.string().regex(/^(\d{10}|\d{12})$/, "ИНН — 10 цифр (организация) или 12 (ИП, физлицо)").optional(),
);

export const clientFormSchema = z.object({
  kind: z.enum(["company", "person"]),
  name: z.string().trim().min(1, "Укажите название или имя").max(200),
  legalName: opt(300),
  inn: innSchema,
  kpp: z.preprocess(blank, z.string().regex(/^\d{9}$/, "КПП — 9 цифр").optional()),
  ogrn: z.preprocess(blank, z.string().regex(/^(\d{13}|\d{15})$/, "ОГРН — 13 цифр (ОГРНИП — 15)").optional()),
  phone: opt(60),
  email: optEmail,
  website: opt(200),
  address: opt(500),
  description: opt(5000),
  segment: z.enum(["internal", "external", "unassigned"]).optional(),
  status: z.enum(["cold", "lead", "active", "paused", "archived"]),
  source: opt(100),
  tags: tagList,
  emailDomains: list,
  ownerId: z.preprocess((v) => (v === "" || v === "none" ? undefined : v), z.string().optional()),
});
export type ClientForm = z.infer<typeof clientFormSchema>;

const group = z.enum(["internal","external","unassigned"]);
export const transferSchema = z.object({
  rows: z.array(z.object({id:z.uuid().toLowerCase(),segment:group,status:clientFormSchema.shape.status})).min(1).max(500),
  destination: group,
  activate: z.boolean(),
}).refine(v=>new Set(v.rows.map(r=>r.id)).size===v.rows.length)
  .refine(v=>!v.activate || (v.destination!=="unassigned" && v.rows.every(r=>r.status==="cold")));

export const contactFormSchema = z.object({
  name: z.string().trim().min(1, "Укажите имя").max(200),
  position: opt(200),
  phone: opt(60),
  email: optEmail,
  telegram: z.preprocess((v) => (typeof v === "string" ? blank(v.replace(/^@/, "")) : v), z.string().max(64).optional()),
  note: opt(2000),
  isPrimary: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
});

export const dealFormSchema = z.object({
  title: z.string().trim().min(1, "Название сделки").max(300),
  clientId: z.uuid("Выберите клиента"),
  stageId: z.uuid("Выберите этап"),
  amount: z.preprocess(
    (v) => (typeof v === "string" ? blank(v.replace(/\s/g, "").replace(",", ".")) : v),
    z.coerce.number({ message: "Сумма — число" }).min(0, "Сумма не может быть отрицательной").max(1e12).optional(),
  ),
  expectedCloseDate: z.preprocess(blank, z.iso.date("Дата в формате ГГГГ-ММ-ДД").optional()),
  ownerId: z.preprocess((v) => (v === "" || v === "none" ? undefined : v), z.string().optional()),
  description: opt(5000),
});

export const taskFormSchema = z.object({
  title: z.string().trim().min(1, "Что нужно сделать?").max(500),
  description: opt(5000),
  dueDate: z.preprocess(blank, z.iso.date().optional()),
  dueTime: z.preprocess(blank, z.string().regex(/^\d{2}:\d{2}$/).optional()),
  priority: z.enum(["low", "normal", "high"]).default("normal"),
  recurrence: z.preprocess((v) => (v === "" || v === "none" ? undefined : v), z.enum(["daily", "weekdays", "weekly", "monthly"]).optional()),
  assigneeId: z.preprocess((v) => (v === "" || v === "none" ? undefined : v), z.string().optional()),
  clientId: z.preprocess(blank, z.uuid().optional()),
  dealId: z.preprocess(blank, z.uuid().optional()),
  /** «Личная»; absent = keep what the task has. */
  personal: z.preprocess((v) => (v === undefined ? undefined : v === "true" || v === "on"), z.boolean().optional()),
});

export const noteFormSchema = z.object({
  body: z.string().trim().min(1, "Пустая заметка").max(20000),
  clientId: z.uuid(),
  dealId: z.preprocess(blank, z.uuid().optional()),
});

export const stageFormSchema = z.object({
  name: z.string().trim().min(1, "Название этапа").max(60),
  color: z.enum(["slate", "blue", "violet", "amber", "emerald", "rose", "cyan"]),
  kind: z.enum(["open", "won", "lost"]),
});

/** Moscow wall-clock date/time → UTC Date (MSK is UTC+3 all year). */
export function moscowToUtc(date: string, time?: string): Date {
  return new Date(`${date}T${time ?? "12:00"}:00+03:00`);
}

/** Next due date for a recurring task (keeps the time of day). */
export function nextOccurrence(due: Date, rule: "daily" | "weekdays" | "weekly" | "monthly"): Date {
  const d = new Date(due);
  if (rule === "daily") d.setUTCDate(d.getUTCDate() + 1);
  if (rule === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  if (rule === "monthly") {
    // Keep the day of month, clamped to the target month's length (31 Jan → 28/29 Feb → 31 Mar is not reachable; we keep the clamp).
    const msk = new Date(d.getTime() + 3 * 3600_000);
    const day = msk.getUTCDate();
    const target = new Date(Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth() + 1, 1, msk.getUTCHours(), msk.getUTCMinutes()));
    const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
    target.setUTCDate(Math.min(day, last));
    return new Date(target.getTime() - 3 * 3600_000);
  }
  if (rule === "weekdays") {
    do d.setUTCDate(d.getUTCDate() + 1);
    while ([0, 6].includes(new Date(d.getTime() + 3 * 3600_000).getUTCDay()));
  }
  return d;
}
