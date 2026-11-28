import { z } from "zod";
import { DOMAIN_RE_SOURCE, TELEGRAM_TOKEN_RE_SOURCE } from "./patterns";

const blankToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : typeof v === "string" ? v.trim() : v);

export const proxyUrlSchema = z.preprocess(
  blankToUndefined,
  z
    .url({ protocol: /^https?$/, message: "Адрес прокси вида http://host:port или http://user:pass@host:port" })
    .optional(),
);

/** Secret fields: blank means «не менять». */
const optionalSecret = z.preprocess(blankToUndefined, z.string().max(500).optional());

export const aiFormSchema = z.object({
  apiKey: optionalSecret.refine((v) => v === undefined || /^sk-ant-[A-Za-z0-9_-]{20,}$/.test(v), "Ключ Anthropic начинается с sk-ant-"),
  model: z.enum(["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"], { message: "Выберите модель" }),
  proxyUrl: proxyUrlSchema,
});

export const telegramFormSchema = z.object({
  token: optionalSecret.refine((v) => v === undefined || new RegExp(TELEGRAM_TOKEN_RE_SOURCE).test(v), "Токен вида 123456789:AA… — скопируйте из @BotFather"),
  proxyUrl: proxyUrlSchema,
});

export const domainFormSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, ""))
    .refine((v) => new RegExp(DOMAIN_RE_SOURCE).test(v), "Домен вида ryurik.example.ru"),
  cloudflareToken: optionalSecret,
});

const port = z.coerce.number().int().min(1, "Порт 1–65535").max(65535, "Порт 1–65535");
const host = z.string().trim().min(3, "Укажите адрес сервера").max(253).regex(/^[a-z0-9.-]+$/i, "Только адрес сервера, без http://");
const checkbox = z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean());

export const mailFormSchema = z.object({
  id: z.preprocess(blankToUndefined, z.uuid().optional()),
  email: z.string().trim().toLowerCase().pipe(z.email("Некорректный email")),
  displayName: z.preprocess(blankToUndefined, z.string().max(120).optional()),
  provider: z.enum(["yandex", "mailru", "gmail", "custom"]),
  username: z.preprocess(blankToUndefined, z.string().max(254).optional()),
  password: optionalSecret,
  imapHost: host, imapPort: port, imapSecure: checkbox,
  smtpHost: host, smtpPort: port, smtpSecure: checkbox,
  ownerUserId: z.preprocess((v) => (v === "shared" || v === "" ? undefined : v), z.string().optional()),
  syncDays: z.coerce.number().int().min(1, "От 1 дня").max(3650, "До 10 лет").default(30),
  saveAttachments: z.preprocess((v) => v === undefined || v === "on" || v === "true" || v === true, z.boolean()),
  signature: z.preprocess(blankToUndefined, z.string().max(2000).optional()),
});
export type MailForm = z.infer<typeof mailFormSchema>;
