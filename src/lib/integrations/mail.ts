import "server-only";
import { ImapFlow } from "imapflow";
import nodemailer from "nodemailer";

export type MailServerConfig = {
  username: string; password: string;
  imapHost: string; imapPort: number; imapSecure: boolean;
  smtpHost: string; smtpPort: number; smtpSecure: boolean;
};
export type MailCheck = { imap: { ok: boolean; message: string }; smtp: { ok: boolean; message: string } };

function mailError(e: unknown, kind: "IMAP" | "SMTP", host: string): string {
  const err = e as { code?: string; authenticationFailed?: boolean; responseCode?: number; response?: string; message?: string; serverResponseCode?: string };
  const text = `${err.response ?? ""} ${err.message ?? ""}`;
  // Network-level failures first: nodemailer wraps them as ESOCKET/ECONNECTION with the real code in the message.
  const net = [err.code, ...(text.match(/E[A-Z_]{4,}/g) ?? [])].find((c) => c && /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ECONNRESET|EHOSTUNREACH)$/.test(c));
  if (net === "ENOTFOUND" || net === "EAI_AGAIN") return `${kind}: сервер ${host} не найден.`;
  if (net === "ECONNREFUSED") return `${kind}: ${host} отклонил соединение — проверьте порт.`;
  if (net === "ETIMEDOUT" || net === "EHOSTUNREACH" || /timeout/i.test(text)) return `${kind}: ${host} не отвечает. Проверьте адрес и порт.`;
  if (net === "ECONNRESET") return `${kind}: ${host} разорвал соединение — проверьте порт и галочку SSL.`;
  if (err.authenticationFailed || err.code === "EAUTH" || err.serverResponseCode === "AUTHENTICATIONFAILED" || /authenticat|invalid credentials|LOGIN failed|password/i.test(text)) {
    return `${kind}: логин или пароль не приняты. Обычно нужен пароль приложения, а не пароль от почты.`;
  }
  if (/certificate|self.signed|SSL|TLS|wrong version/i.test(text)) return `${kind}: ошибка шифрования — проверьте порт и галочку SSL.`;
  return `${kind}: ${err.message ?? "не удалось подключиться"}`;
}

export async function checkImap(c: MailServerConfig) {
  const client = new ImapFlow({
    host: c.imapHost, port: c.imapPort, secure: c.imapSecure,
    auth: { user: c.username, pass: c.password },
    logger: false, connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 30_000,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    const status = await client.status("INBOX", { messages: true, unseen: true });
    await client.logout().catch(() => undefined);
    if (!status) return { ok: true, message: "IMAP: вход выполнен." };
    return { ok: true, message: `IMAP: вход выполнен, во «Входящих» ${status.messages ?? 0} писем (${status.unseen ?? 0} непрочитанных).` };
  } catch (e) {
    client.close();
    return { ok: false, message: mailError(e, "IMAP", c.imapHost) };
  }
}

export async function checkSmtp(c: MailServerConfig) {
  const transport = nodemailer.createTransport({
    host: c.smtpHost, port: c.smtpPort, secure: c.smtpSecure,
    auth: { user: c.username, pass: c.password },
    connectionTimeout: 15_000, greetingTimeout: 15_000, socketTimeout: 20_000,
  });
  try {
    await transport.verify();
    return { ok: true, message: "SMTP: отправка писем разрешена." };
  } catch (e) {
    return { ok: false, message: mailError(e, "SMTP", c.smtpHost) };
  } finally {
    transport.close();
  }
}

export async function checkMail(c: MailServerConfig): Promise<MailCheck> {
  const [imap, smtp] = await Promise.all([checkImap(c), checkSmtp(c)]);
  return { imap, smtp };
}
