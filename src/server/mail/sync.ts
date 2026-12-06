import { Readable } from "node:stream";
import { ensurePersonalMailFolder } from "@/server/documents/folders";
import { ImapFlow, type FetchMessageObject } from "imapflow";
import { simpleParser, type AddressObject, type ParsedMail } from "mailparser";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailMessage, mailSyncState, mailThread, type Addr, type MailAttachment } from "@/db/schema";
import { decryptSecret } from "@/lib/secrets";
import { getSetting } from "@/lib/settings/store";
import { logActivity } from "@/server/activity";
import { storeDocument, UploadError } from "@/server/documents/service";
import { findClientByEmails } from "./linking";
import { onIncomingEmail } from "./hooks";

type Account = typeof mailAccount.$inferSelect;
const MAX_PER_RUN = 300;

function addrs(a: AddressObject | AddressObject[] | undefined): Addr[] {
  const list = Array.isArray(a) ? a : a ? [a] : [];
  return list.flatMap((x) => x.value).filter((v) => v.address).map((v) => ({ name: v.name || undefined, address: v.address!.toLowerCase() }));
}

export function normalizeSubject(s: string) {
  return s.replace(/^\s*((re|fwd?|aw|wg|отв|пересл)(\[\d+\])?\s*:\s*)+/gi, "").trim();
}

export function makeSnippet(text: string) {
  return text
    .split("\n")
    .filter((l) => !l.startsWith(">"))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 220);
}

export function imapClient(a: Account) {
  const c = new ImapFlow({
    host: a.imapHost, port: a.imapPort, secure: a.imapSecure,
    auth: { user: a.username, pass: decryptSecret(a.passwordEnc) },
    logger: false, connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 120_000,
  });
  c.on("error", (e) => console.error("imap error", a.email, e.message));
  return c;
}

export async function findSentFolder(c: ImapFlow) {
  const boxes = await c.list();
  return (
    boxes.find((b) => b.specialUse === "\\Sent")?.path ??
    boxes.find((b) => /^(sent|sent items|sent messages|отправленные)$/i.test(b.name))?.path ??
    null
  );
}

async function threadFor(accountId: string, parsed: ParsedMail, subject: string, at: Date) {
  const refs = [parsed.inReplyTo, ...(Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [])].filter(Boolean) as string[];
  if (refs.length) {
    const [hit] = await db.select({ threadId: mailMessage.threadId }).from(mailMessage)
      .where(and(eq(mailMessage.accountId, accountId), inArray(mailMessage.messageId, refs))).limit(1);
    if (hit) return hit.threadId;
  }
  const [t] = await db.insert(mailThread).values({ accountId, subject: normalizeSubject(subject) || "(без темы)", lastMessageAt: at }).returning({ id: mailThread.id });
  return t.id;
}

export async function refreshThread(threadId: string) {
  await db.execute(sql`
    update mail_thread t set
      message_count = s.n, unread_count = s.unread, last_message_at = s.last_at, has_attachments = s.att,
      participants = s.parts, last_snippet = s.snip, last_from = s.from_label,
      client_id = coalesce(t.client_id, s.client_id)
    from (
      select count(*)::int n,
        count(*) filter (where not is_read and direction = 'in')::int unread,
        max(date) last_at,
        bool_or(jsonb_array_length(attachments) > 0) att,
        array(select distinct x from unnest(array_agg(from_addr)) x where x is not null limit 10) parts,
        (array_agg(snippet order by date desc))[1] snip,
        (array_agg(coalesce(nullif(from_name, ''), from_addr) order by date desc))[1] from_label,
        (array_agg(client_id order by date desc) filter (where client_id is not null))[1] client_id
      from mail_message where thread_id = ${threadId}
    ) s where t.id = ${threadId}`);
}

function inlineCidImages(html: string, parsed: ParsedMail) {
  return html.replace(/cid:([^"'\s>)]+)/gi, (m, cid: string) => {
    const att = parsed.attachments.find((a) => a.cid && a.cid.replace(/[<>]/g, "") === cid.replace(/[<>]/g, ""));
    if (!att || att.size > 400_000) return m;
    return `data:${att.contentType};base64,${att.content.toString("base64")}`;
  });
}

/** Parse + store one fetched IMAP message. Returns the new row id, or null when it was a duplicate. */
export async function storeFetched(account: Account, folder: string, uidValidity: number, msg: Pick<FetchMessageObject, "uid" | "source" | "flags">, isSent: boolean) {
  if (!msg.source) return null;
  const parsed = await simpleParser(msg.source, { skipImageLinks: true });
  const messageId = parsed.messageId ?? null;
  if (messageId) {
    const [dup] = await db.select({ id: mailMessage.id, uid: mailMessage.uid }).from(mailMessage)
      .where(and(eq(mailMessage.accountId, account.id), eq(mailMessage.messageId, messageId))).limit(1);
    if (dup) {
      if (dup.uid == null) await db.update(mailMessage).set({ folder, uid: msg.uid, uidValidity }).where(eq(mailMessage.id, dup.id));
      return null;
    }
  }
  const from = addrs(parsed.from)[0];
  const to = addrs(parsed.to);
  const cc = addrs(parsed.cc);
  const direction: "in" | "out" = isSent || from?.address === account.email ? "out" : "in";
  const date = parsed.date && !isNaN(parsed.date.getTime()) ? parsed.date : new Date();
  const subject = parsed.subject ?? "";
  const text = (parsed.text ?? "").slice(0, 500_000);
  const html = parsed.html ? inlineCidImages(parsed.html, parsed).slice(0, 2_000_000) : null;
  const ownDomain = account.email.split("@")[1];
  const mailSettings = (await getSetting("mail")).value;
  const clientId = mailSettings.autoLinkClients
    ? await findClientByEmails(direction === "in" ? [from?.address ?? "", ...cc.map((c) => c.address)] : [...to, ...cc].map((x) => x.address), [ownDomain])
    : null;
  const threadId = await threadFor(account.id, parsed, subject, date);

  const attachments: MailAttachment[] = [];
  for (const att of parsed.attachments) {
    const isInlineImage = att.contentDisposition === "inline" && att.cid && att.contentType.startsWith("image/");
    if (isInlineImage && att.size < 400_000) continue;
    const item: MailAttachment = { filename: att.filename ?? "вложение", size: att.size, mime: att.contentType, contentId: att.cid ?? null, documentId: null };
    if (account.saveAttachments) {
      try {
        item.documentId = await storeDocument({
          stream: Readable.from(att.content), filename: item.filename, mime: att.contentType, userId: null,
          clientId, source: "email", sourceRef: messageId, title: item.filename,
          // A personal mailbox stays private: its attachments go to a folder only the owner can open.
          folderId: account.ownerUserId ? await ensurePersonalMailFolder(account.ownerUserId, account.email) : null,
        });
      } catch (e) {
        if (!(e instanceof UploadError)) console.error("attachment save failed", e);
      }
    }
    attachments.push(item);
  }

  const [row] = await db.insert(mailMessage).values({
    accountId: account.id, threadId, folder, uidValidity, uid: msg.uid, messageId,
    inReplyTo: parsed.inReplyTo ?? null,
    references: Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [],
    direction, fromAddr: from?.address ?? null, fromName: from?.name ?? null, to, cc, subject, date,
    snippet: makeSnippet(text), textBody: text, htmlBody: html, attachments,
    isRead: direction === "out" || !!msg.flags?.has("\\Seen"), clientId,
  }).onConflictDoNothing().returning({ id: mailMessage.id });
  if (!row) return null;
  await refreshThread(threadId);
  if (clientId) {
    // The subject of a letter in someone's personal mailbox is not for the whole team.
    await logActivity({ clientId, type: direction === "in" ? "email_in" : "email_out", summary: account.ownerUserId ? "Письмо в личном ящике сотрудника" : subject || "(без темы)", refType: "mail_thread", refId: threadId, meta: account.ownerUserId ? {} : { from: from?.address } });
  }
  if (direction === "in") await onIncomingEmail(row.id).catch((e) => console.error("inbox hook failed", e));
  return row.id;
}

async function syncFolder(c: ImapFlow, account: Account, path: string, isSent: boolean) {
  const lock = await c.getMailboxLock(path);
  try {
    const box = c.mailbox;
    if (!box) return 0;
    const uidValidity = Number(box.uidValidity);
    let [state] = await db.select().from(mailSyncState).where(and(eq(mailSyncState.accountId, account.id), eq(mailSyncState.folder, path)));
    if (!state) [state] = await db.insert(mailSyncState).values({ accountId: account.id, folder: path }).returning();
    let lastUid = state.uidValidity === uidValidity ? Number(state.lastUid) : 0;
    let uids: number[];
    if (lastUid === 0) {
      const since = new Date(Date.now() - account.syncDays * 86_400_000);
      uids = ((await c.search({ since }, { uid: true })) || []) as number[];
    } else {
      uids = (((await c.search({ uid: `${lastUid + 1}:*` }, { uid: true })) || []) as number[]).filter((u) => u > lastUid);
    }
    uids.sort((a, b) => a - b);
    const batch = uids.slice(0, MAX_PER_RUN);
    let stored = 0;
    if (batch.length) {
      for await (const msg of c.fetch(batch, { uid: true, source: true, flags: true }, { uid: true })) {
        if ((await storeFetched(account, path, uidValidity, msg, isSent)) !== null) stored++;
        lastUid = Math.max(lastUid, msg.uid);
      }
    }
    await db.update(mailSyncState).set({ uidValidity, lastUid, syncedAt: new Date(), error: null }).where(eq(mailSyncState.id, state.id));
    return stored;
  } finally {
    lock.release();
  }
}

let lockRedis: import("ioredis").default | null = null;
async function withAccountLock<T>(accountId: string, fn: () => Promise<T>): Promise<T | { skipped: "locked" }> {
  const { default: IORedis } = await import("ioredis");
  const { redisConnection } = await import("@/lib/queue");
  lockRedis ??= new IORedis(redisConnection());
  const key = `ryurik:mail-sync-lock:${accountId}`;
  const token = `${process.pid}-${Date.now()}`;
  if ((await lockRedis.set(key, token, "EX", 900, "NX")) !== "OK") return { skipped: "locked" };
  try {
    return await fn();
  } finally {
    if ((await lockRedis.get(key)) === token) await lockRedis.del(key);
  }
}

export async function syncAccount(accountId: string) {
  return withAccountLock(accountId, () => syncAccountUnlocked(accountId));
}

async function syncAccountUnlocked(accountId: string) {
  const [account] = await db.select().from(mailAccount).where(eq(mailAccount.id, accountId));
  if (!account || !account.isActive) return { skipped: true };
  const c = imapClient(account);
  try {
    await c.connect();
    const inbox = await syncFolder(c, account, "INBOX", false);
    const sentPath = await findSentFolder(c);
    const sent = sentPath ? await syncFolder(c, account, sentPath, true) : 0;
    await db.update(mailAccount).set({ lastCheckAt: new Date(), lastCheckOk: true }).where(eq(mailAccount.id, accountId));
    return { inbox, sent };
  } catch (e) {
    const message = (e as Error).message;
    await db.update(mailSyncState).set({ error: message, syncedAt: new Date() }).where(eq(mailSyncState.accountId, accountId));
    await db.update(mailAccount).set({ lastCheckAt: new Date(), lastCheckOk: false, lastCheckMessage: `Синхронизация: ${message}` }).where(eq(mailAccount.id, accountId));
    throw e;
  } finally {
    await c.logout().catch(() => c.close());
  }
}

export async function syncAll() {
  const accounts = await db.select({ id: mailAccount.id }).from(mailAccount).where(eq(mailAccount.isActive, true));
  const out: Record<string, unknown> = {};
  for (const a of accounts) {
    try {
      out[a.id] = await syncAccount(a.id);
    } catch (e) {
      out[a.id] = { error: (e as Error).message };
    }
  }
  return out;
}
