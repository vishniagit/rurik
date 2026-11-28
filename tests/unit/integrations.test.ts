import { describe, expect, it, beforeAll } from "vitest";
import { randomBytes } from "node:crypto";
import { aiFormSchema, domainFormSchema, mailFormSchema, telegramFormSchema } from "@/lib/validation/integrations";
import { guessPreset, presetById } from "@/lib/integrations/mail-presets";

beforeAll(() => {
  process.env.APP_ENCRYPTION_KEY = randomBytes(32).toString("base64");
});

describe("secrets", () => {
  it("round-trips, uses a fresh IV and detects tampering", async () => {
    const { encryptSecret, decryptSecret, maskSecret } = await import("@/lib/secrets");
    const a = encryptSecret("sk-ant-secret-value");
    const b = encryptSecret("sk-ant-secret-value");
    expect(a).not.toBe(b);
    expect(a.startsWith("v1:")).toBe(true);
    expect(decryptSecret(a)).toBe("sk-ant-secret-value");
    const bad = a.slice(0, -4) + (a.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => decryptSecret(bad)).toThrow();
    expect(maskSecret("sk-ant-abcdef1234")).toBe("••••1234");
    expect(maskSecret("")).toBeNull();
  });
});

describe("integration forms", () => {
  it("AI: blank key means keep, wrong prefix rejected, proxy must be http(s)", () => {
    expect(aiFormSchema.parse({ apiKey: "  ", model: "claude-opus-5-5", proxyUrl: "" })).toEqual({ apiKey: undefined, model: "claude-opus-5-5", proxyUrl: undefined });
    expect(aiFormSchema.safeParse({ apiKey: "abc", model: "claude-opus-5-5" }).success).toBe(false);
    expect(aiFormSchema.safeParse({ model: "claude-opus-5-5", proxyUrl: "socks5://h:1" }).success).toBe(false);
    expect(aiFormSchema.parse({ model: "claude-sonnet-5-5", proxyUrl: "http://u:p@10.77.0.1:3128" }).proxyUrl).toBe("http://u:p@10.77.0.1:3128");
  });
  it("Telegram token format", () => {
    expect(telegramFormSchema.safeParse({ token: "123456789:AAH-abcdefghijklmnopqrstuvwxyz012345" }).success).toBe(true);
    expect(telegramFormSchema.safeParse({ token: "not-a-token" }).success).toBe(false);
  });
  it("Domain is normalised from a pasted URL", () => {
    expect(domainFormSchema.parse({ domain: " https://Ryurik.Planner-RM.ru/login " }).domain).toBe("ryurik.planner-rm.ru");
    expect(domainFormSchema.safeParse({ domain: "localhost" }).success).toBe(false);
  });
  it("Mail form coerces ports and checkboxes, treats 'shared' as no owner", () => {
    const r = mailFormSchema.parse({
      email: "Sales@Yandex.ru", provider: "yandex", password: "app-pass",
      imapHost: "imap.yandex.ru", imapPort: "993", imapSecure: "true",
      smtpHost: "smtp.yandex.ru", smtpPort: "465", smtpSecure: "false", ownerUserId: "shared",
    });
    expect(r).toMatchObject({ email: "sales@yandex.ru", imapPort: 993, imapSecure: true, smtpSecure: false, ownerUserId: undefined });
    expect(mailFormSchema.safeParse({ email: "a@b.ru", provider: "custom", imapHost: "http://x", imapPort: "0", smtpHost: "s.ru", smtpPort: "25" }).success).toBe(false);
  });
});

describe("mail presets", () => {
  it("guesses the provider from the address", () => {
    expect(guessPreset("me@ya.ru")).toBe("yandex");
    expect(guessPreset("me@bk.ru")).toBe("mailru");
    expect(guessPreset("me@gmail.com")).toBe("gmail");
    expect(guessPreset("me@vkusimira.com")).toBe("custom");
    expect(presetById("yandex").imapHost).toBe("imap.yandex.ru");
    expect(presetById("nope").id).toBe("custom");
  });
});

describe("csv", () => {
  it("parses ; with quotes and maps Russian headers", async () => {
    const { parseCsv, autoMap, toCsv } = await import("@/lib/csv");
    const rows = parseCsv('﻿Название;ИНН;Телефон;Комментарий\r\n"ООО ""Ромашка""";7701234567;+7 900;"две\nстроки"\r\n');
    expect(rows).toEqual([["Название", "ИНН", "Телефон", "Комментарий"], ['ООО "Ромашка"', "7701234567", "+7 900", "две\nстроки"]]);
    expect(autoMap(rows[0])).toEqual({ 0: "name", 1: "inn", 2: "phone", 3: "description" });
    expect(parseCsv(toCsv([["a;b", 'q"'], [1, null]]))).toEqual([["a;b", 'q"'], ["1", ""]]);
  });
});
