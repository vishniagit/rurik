import nodemailer from "nodemailer";
import MailComposer from "nodemailer/lib/mail-composer";
import { and, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { document, documentVersion, mailAccount, mailSignature, mailMessage, mailThread, type Addr, type MailAttachment } from "@/db/schema";
import { decryptSecret } from "@/lib/secrets";
import { logActivity } from "@/server/activity";
import { storagePath } from "@/server/documents/storage";
import { findClientByEmails } from "./linking";
import { findSentFolder, imapClient, makeSnippet, normalizeSubject, refreshThread } from "./sync";

export type SendInput = {
  accountId: string; to: Addr[]; cc: Addr[]; subject: string; text: string;
  replyToMessageId?: string | null; documentIds?: string[]; userId: string; clientId?: string | null;
  /** Called right after SMTP accepted the letter (before any bookkeeping that could fail). */
  afterSmtp?: () => Promise<void>;
};

export function textToHtml(text: string) {
  const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${esc.replace(/\n/g, "<br>")}</div>`;
}

export async function sendMail(input: SendInput) {
  const [account] = await db.select().from(mailAccount).where(eq(mailAccount.id, input.accountId));
  if (!account) throw new Error("Ящик не найден");
  let parent: typeof mailMessage.$inferSelect | undefined;
  if (input.replyToMessageId) [parent] = await db.select().from(mailMessage).where(eq(mailMessage.id, input.replyToMessageId));
  // A reply from another mailbox starts its own thread instead of writing into a foreign one.
  if (parent && parent.accountId !== account.id) parent = { ...parent, threadId: undefined as unknown as string };

  // The writer's own signature wins over the mailbox signature.
  const [own] = input.userId ? await db.select({ text: mailSignature.text }).from(mailSignature).where(eq(mailSignature.userId, input.userId)) : [];
  const signature = own?.text || account.signature;
  const body = signature ? `${input.text}\n\n-- \n${signature}` : input.text;
  const docs = input.documentIds?.length
    ? await db.select({ d: document, v: documentVersion }).from(document)
        .innerJoin(documentVersion, and(eq(documentVersion.documentId, document.id), eq(documentVersion.version, document.version)))
        .where(and(inArray(document.id, input.documentIds), isNull(document.deletedAt)))
    : [];
  // A file deleted since the letter was written must not silently vanish from it.
  if (input.documentIds?.length && docs.length !== new Set(input.documentIds).size) throw new Error("Вложение удалено или недоступно — проверьте файлы письма");
  const refs = parent ? [...parent.references, ...(parent.messageId ? [parent.messageId] : [])] : [];
  const mail = {
    from: { name: account.displayName ?? "", address: account.email },
    to: input.to.map((a) => ({ name: a.name ?? "", address: a.address })),
    cc: input.cc.map((a) => ({ name: a.name ?? "", address: a.address })),
    subject: input.subject,
    text: body,
    html: textToHtml(body),
    inReplyTo: parent?.messageId ?? undefined,
    references: refs.length ? refs : undefined,
    attachments: docs.map(({ v }) => ({ filename: v.filename, path: storagePath(v.storageKey), contentType: v.mime })),
  };

  const transport = nodemailer.createTransport({
    host: account.smtpHost, port: account.smtpPort, secure: account.smtpSecure,
    auth: { user: account.username, pass: decryptSecret(account.passwordEnc) }, connectionTimeout: 20_000,
  });
  const raw = await new MailComposer(mail).compile().build();
  const messageId = /^Message-ID:\s*(<[^>]+>)/im.exec(raw.toString("utf8", 0, 4000))?.[1] ?? null;
  try {
    await transport.sendMail({ envelope: { from: account.email, to: [...input.to, ...input.cc].map((a) => a.address) }, raw });
  } finally {
    transport.close();
  }
  await input.afterSmtp?.();

  // Gmail stores SMTP-sent mail itself; other providers need an explicit copy in «Отправленные».
  if (account.provider !== "gmail") {
    const c = imapClient(account);
    try {
      await c.connect();
      const sent = await findSentFolder(c);
      if (sent) await c.append(sent, raw, ["\\Seen"]);
    } catch (e) {
      console.error("append to Sent failed", e);
    } finally {
      await c.logout().catch(() => c.close());
    }
  }

  const clientId = input.clientId ?? parent?.clientId ?? (await findClientByEmails([...input.to, ...input.cc].map((a) => a.address), [account.email.split("@")[1]]));
  let threadId: string | undefined = parent?.threadId || undefined;
  if (!threadId) {
    const [t] = await db.insert(mailThread).values({ accountId: account.id, subject: normalizeSubject(input.subject) || "(без темы)", lastMessageAt: new Date(), clientId }).returning({ id: mailThread.id });
    threadId = t.id;
  }
  const attachments: MailAttachment[] = docs.map(({ d, v }) => ({ filename: v.filename, size: v.size, mime: v.mime, documentId: d.id }));
  const [row] = await db.insert(mailMessage).values({
    accountId: account.id, threadId, folder: "Sent", messageId, inReplyTo: parent?.messageId ?? null, references: refs,
    direction: "out", fromAddr: account.email, fromName: account.displayName, to: input.to, cc: input.cc, subject: input.subject,
    date: new Date(), snippet: makeSnippet(body), textBody: body, htmlBody: null, attachments, isRead: true, clientId, sentBy: input.userId,
  }).returning({ id: mailMessage.id });
  await refreshThread(threadId);
  if (clientId) await logActivity({ clientId, type: "email_out", summary: account.ownerUserId ? "Письмо из личного ящика сотрудника" : input.subject || "(без темы)", refType: "mail_thread", refId: threadId, actorId: input.userId });
  return { id: row.id, threadId };
}
