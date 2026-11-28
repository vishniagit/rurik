export type MailPreset = {
  id: "yandex" | "mailru" | "gmail" | "custom";
  label: string;
  imapHost: string; imapPort: number; imapSecure: boolean;
  smtpHost: string; smtpPort: number; smtpSecure: boolean;
  domains: string[];
  help: string;
  helpUrl?: string;
};

export const MAIL_PRESETS: MailPreset[] = [
  {
    id: "yandex", label: "Яндекс / Яндекс 360",
    imapHost: "imap.yandex.ru", imapPort: 993, imapSecure: true,
    smtpHost: "smtp.yandex.ru", smtpPort: 465, smtpSecure: true,
    domains: ["yandex.ru", "ya.ru", "yandex.com", "yandex.by", "yandex.kz", "narod.ru"],
    help: "Нужен пароль приложения (тип «Почта»), а в настройках Яндекс Почты → «Почтовые программы» включите доступ по IMAP.",
    helpUrl: "https://id.yandex.ru/security/app-passwords",
  },
  {
    id: "mailru", label: "Mail.ru",
    imapHost: "imap.mail.ru", imapPort: 993, imapSecure: true,
    smtpHost: "smtp.mail.ru", smtpPort: 465, smtpSecure: true,
    domains: ["mail.ru", "bk.ru", "inbox.ru", "list.ru", "internet.ru"],
    help: "Нужен «пароль для внешних приложений» с доступом IMAP/SMTP.",
    helpUrl: "https://account.mail.ru/user/2-step-auth/passwords/",
  },
  {
    id: "gmail", label: "Gmail / Google Workspace",
    imapHost: "imap.gmail.com", imapPort: 993, imapSecure: true,
    smtpHost: "smtp.gmail.com", smtpPort: 465, smtpSecure: true,
    domains: ["gmail.com", "googlemail.com"],
    help: "Нужен пароль приложения (требует двухэтапной аутентификации в аккаунте Google).",
    helpUrl: "https://myaccount.google.com/apppasswords",
  },
  {
    id: "custom", label: "Другой сервер",
    imapHost: "", imapPort: 993, imapSecure: true,
    smtpHost: "", smtpPort: 465, smtpSecure: true,
    domains: [],
    help: "Адреса серверов IMAP и SMTP подскажет ваш почтовый провайдер или администратор.",
  },
];

export function presetById(id: string): MailPreset {
  return MAIL_PRESETS.find((p) => p.id === id) ?? MAIL_PRESETS[MAIL_PRESETS.length - 1];
}

export function guessPreset(email: string): MailPreset["id"] {
  const domain = email.split("@")[1]?.toLowerCase().trim() ?? "";
  return MAIL_PRESETS.find((p) => p.domains.includes(domain))?.id ?? "custom";
}
