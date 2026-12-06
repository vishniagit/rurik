import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Bot, Keyboard, type Context } from "grammy";
import { HttpsProxyAgent } from "https-proxy-agent";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, clientChat, clientChatMessage, contact } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { httpFetch } from "@/lib/integrations/http";
import { escHtml } from "@/lib/html";
import { logActivity } from "@/server/activity";
import { storeDocument } from "@/server/documents/service";

/**
 * The company's client-facing bot: customers write to it, conversations show up in «Чаты» and in the client card,
 * managers answer from Рюрик. Runs in the worker next to the team bot, with its own token.
 */
let bot: Bot | null = null;
let currentToken: string | null = null;
const API_ROOT = () => process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";

export function clientBotRunning() {
  return !!bot;
}

const digits = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").replace(/^8(\d{10})$/, "7$1");

/** Find a client by phone (client card or any of its contacts). */
async function clientByPhone(phone: string) {
  const d = digits(phone);
  if (d.length < 10) return null;
  const tail = d.slice(-10);
  const [c] = await db.select({ id: client.id }).from(client)
    .where(and(isNull(client.deletedAt), sql`right(regexp_replace(coalesce(${client.phone}, ''), '\\D', '', 'g'), 10) = ${tail}`)).limit(1);
  if (c) return c.id;
  const [ct] = await db.select({ clientId: contact.clientId }).from(contact)
    .innerJoin(client, eq(client.id, contact.clientId))
    .where(and(isNull(client.deletedAt), sql`right(regexp_replace(coalesce(${contact.phone}, ''), '\\D', '', 'g'), 10) = ${tail}`)).limit(1);
  return ct?.clientId ?? null;
}

async function chatFor(ctx: Context) {
  const chatId = ctx.chat!.id;
  const from = ctx.from;
  const name = [from?.first_name, from?.last_name].filter(Boolean).join(" ") || from?.username || `Telegram ${chatId}`;
  const [existing] = await db.select().from(clientChat).where(eq(clientChat.tgChatId, chatId));
  if (existing) return { chat: existing, created: false };
  const [chat] = await db.insert(clientChat).values({ tgChatId: chatId, tgUsername: from?.username ?? null, name }).onConflictDoNothing().returning();
  return { chat: chat ?? (await db.select().from(clientChat).where(eq(clientChat.tgChatId, chatId)))[0], created: !!chat };
}

async function notifyTeam(chat: typeof clientChat.$inferSelect, text: string) {
  const { notifyUsers, adminIds } = await import("@/server/notify");
  const [c] = chat.clientId ? await db.select({ ownerId: client.ownerId, name: client.name }).from(client).where(eq(client.id, chat.clientId)) : [];
  const to = chat.assigneeId ? [chat.assigneeId] : c?.ownerId ? [c.ownerId] : await adminIds();
  await notifyUsers(to, "newEmail", `💬 <b>${escHtml(c?.name ?? chat.name)}</b> пишет в Telegram:\n${escHtml(text.slice(0, 300))}`, `/chats/${chat.id}`).catch(() => undefined);
}

async function saveIncoming(ctx: Context, text: string, documentId: string | null) {
  const { chat } = await chatFor(ctx);
  const [{ n: before }] = await db.select({ n: sql<number>`count(*)::int` }).from(clientChatMessage).where(and(eq(clientChatMessage.chatId, chat.id), eq(clientChatMessage.direction, "in")));
  await db.insert(clientChatMessage).values({ chatId: chat.id, direction: "in", text, documentId, tgMessageId: ctx.message?.message_id ?? null });
  await db.update(clientChat).set({ lastMessageAt: new Date(), lastText: text.slice(0, 300) || "📎 файл", unread: sql`${clientChat.unread} + 1`, status: "open", blocked: false }).where(eq(clientChat.id, chat.id));
  if (chat.clientId) {
    await logActivity({ clientId: chat.clientId, type: "telegram", summary: `Telegram: ${text.slice(0, 200) || "файл"}`, refType: "client_chat", refId: chat.id });
    if (documentId) {
      const { document } = await import("@/db/schema");
      await db.update(document).set({ clientId: chat.clientId }).where(and(eq(document.id, documentId), isNull(document.clientId)));
    }
  } else if (before === 0) {
    // A stranger: put the first message into «Входящие» so AI/people can find or create the client.
    const { createInboxItem } = await import("@/server/inbox/create");
    await createInboxItem({ source: "telegram", sourceRef: `clientchat:${chat.id}`, title: text.split("\n")[0].slice(0, 120) || "Новый чат в Telegram", body: text, fromLabel: `Клиент в Telegram: ${chat.name}${chat.tgUsername ? ` (@${chat.tgUsername})` : ""}`, documentIds: documentId ? [documentId] : [] }).catch(() => undefined);
  }
  // At most one notification per chat every 10 minutes — a chatty customer shouldn't flood the team.
  if (await onceIn(`ryurik:clientbot:notify:${chat.id}`, 600)) await notifyTeam(chat, text || "📎 файл");
}

async function onceIn(key: string, seconds: number) {
  const { redis } = await import("@/lib/redis");
  return (await redis().set(key, "1", "EX", seconds, "NX").catch(() => "OK")) === "OK";
}

/** Per-chat flood guard: 30 messages per 10 minutes. */
async function tooMany(chatId: number) {
  const { redis } = await import("@/lib/redis");
  const key = `ryurik:clientbot:rate:${chatId}`;
  const n = await redis().incr(key).catch(() => 0);
  if (n === 1) await redis().expire(key, 600).catch(() => undefined);
  return n > 30;
}

async function download(token: string, fileId: string, name: string, proxy: string | null) {
  const info = await bot!.api.getFile(fileId);
  if (!info.file_path) throw new Error("Файл недоступен");
  const res = await httpFetch(`${API_ROOT()}/file/bot${token}/${info.file_path}`, {}, { proxyUrl: proxy, timeoutMs: 120_000 });
  if (!res.ok || !res.body) throw new Error(`Файл не скачался (${res.status})`);
  const dir = await mkdtemp(join(tmpdir(), "ryurik-cb-"));
  const path = join(/* turbopackIgnore: true */ dir, basename(name).replace(/[/\\\0]/g, "_").slice(0, 120) || "file");
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(path));
  return { path, dir };
}

function build(token: string, proxy: string | null) {
  const b = new Bot(token, { client: { apiRoot: API_ROOT(), ...(proxy ? { baseFetchConfig: { agent: new HttpsProxyAgent(proxy), compress: true } } : {}) } });
  b.use(async (ctx, next) => {
    if (ctx.chat?.type !== "private") return;
    return next();
  });
  b.command("start", async (ctx) => {
    const cfg = (await getSetting("clientBot")).value;
    const { chat } = await chatFor(ctx);
    if (chat.blocked) await db.update(clientChat).set({ blocked: false }).where(eq(clientChat.id, chat.id));
    const kb = cfg.askPhone ? new Keyboard().requestContact("📱 Поделиться номером").resized().oneTime() : undefined;
    await ctx.reply(cfg.greeting + (cfg.askPhone ? "\n\nЧтобы мы сразу поняли, кто вы, можно поделиться номером телефона кнопкой ниже." : ""), { reply_markup: kb });
  });
  b.on("message:contact", async (ctx) => {
    const ct = ctx.message.contact;
    // Only the sender's own number (Telegram fills user_id for it) identifies them; a forwarded contact card can carry any number.
    if (ct.user_id !== ctx.from.id) return void ctx.reply("Пожалуйста, поделитесь своим номером кнопкой «📱 Поделиться номером».");
    const { chat } = await chatFor(ctx);
    const clientId = chat.clientId ?? (await clientByPhone(ct.phone_number));
    await db.update(clientChat).set({ phone: ct.phone_number, clientId }).where(eq(clientChat.id, chat.id));
    await ctx.reply("Спасибо! Напишите, чем можем помочь.", { reply_markup: { remove_keyboard: true } });
    await saveIncoming(ctx, `📱 Поделился номером ${ct.phone_number}`, null);
  });
  b.on("message", async (ctx) => {
    const msg = ctx.message;
    if (await tooMany(ctx.chat.id)) return;
    const cfg = (await getSetting("clientBot")).value;
    const text = msg.text ?? msg.caption ?? "";
    const file = msg.document ? { id: msg.document.file_id, name: msg.document.file_name ?? "файл", mime: msg.document.mime_type ?? null }
      : msg.photo ? { id: msg.photo.at(-1)!.file_id, name: `Фото ${msg.message_id}.jpg`, mime: "image/jpeg" }
        : msg.voice ? { id: msg.voice.file_id, name: `Голосовое ${msg.message_id}.ogg`, mime: "audio/ogg" } : null;
    let documentId: string | null = null;
    const size = msg.document?.file_size ?? msg.photo?.at(-1)?.file_size ?? msg.voice?.file_size ?? 0;
    if (file && size > 20 * 1024 * 1024) return void ctx.reply("Файл больше 20 МБ — пришлите, пожалуйста, ссылку.");
    if (file) {
      const tmp = await download(token, file.id, file.name, proxy).catch(() => null);
      if (tmp) {
        try {
          documentId = await storeDocument({ stream: (await import("node:fs")).createReadStream(tmp.path), filename: file.name, mime: file.mime, userId: null, source: "telegram" });
        } finally {
          await rm(tmp.dir, { recursive: true, force: true });
        }
      }
    }
    if (!text && !documentId) return void ctx.reply("Пока понимаю текст, фото, файлы и голосовые сообщения.");
    await saveIncoming(ctx, text, documentId);
    if (cfg.offHoursReply.trim()) {
      const h = Number(new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
      const dow = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Moscow", weekday: "short" }).format(new Date());
      if ((h < 9 || h >= 19 || dow === "Sat" || dow === "Sun") && (await onceIn(`ryurik:clientbot:offhours:${ctx.chat.id}`, 6 * 3600))) await ctx.reply(cfg.offHoursReply.trim()).catch(() => undefined);
    }
  });
  b.catch((e) => console.error("client bot error", e.message));
  return b;
}

export async function syncClientBot() {
  const s = await getSetting("clientBot");
  const tg = await getSetting("telegram");
  const token = s.value.enabled ? s.secret.token ?? null : null;
  if (token === currentToken) return;
  if (bot) {
    await bot.stop().catch(() => undefined);
    bot = null;
  }
  currentToken = token;
  if (!token) return;
  bot = build(token, tg.value.proxyUrl || null);
  void bot.start({ drop_pending_updates: false, allowed_updates: ["message"], onStart: (i) => console.log(`client bot: @${i.username} polling`) })
    .catch((e) => console.error("client bot polling stopped", e.message));
}

/** From Рюрик to the customer — direct Bot API call, works from the app process. */
export async function sendToClient(chatRowId: string, text: string, userId: string, documentId?: string | null) {
  const s = await getSetting("clientBot");
  const tg = await getSetting("telegram");
  if (!s.secret.token) throw new Error("Бот для клиентов не подключён");
  const [chat] = await db.select().from(clientChat).where(eq(clientChat.id, chatRowId));
  if (!chat) throw new Error("Чат не найден");
  let messageId: number | null = null;
  if (documentId) {
    const { latestVersion } = await import("@/server/documents/service");
    const { storagePath } = await import("@/server/documents/storage");
    const { readFile } = await import("node:fs/promises");
    const v = await latestVersion(documentId);
    if (!v) throw new Error("Документ не найден");
    const form = new FormData();
    form.set("chat_id", String(chat.tgChatId));
    if (text) form.set("caption", text.slice(0, 1000));
    form.set("document", new Blob([new Uint8Array(await readFile(storagePath(v.version.storageKey)))], { type: v.version.mime }), v.version.filename);
    const r = await httpFetch(`${API_ROOT()}/bot${s.secret.token}/sendDocument`, { method: "POST", body: form as never }, { proxyUrl: tg.value.proxyUrl, timeoutMs: 120_000 });
    const j = (await r.json()) as { ok: boolean; result?: { message_id: number }; description?: string };
    if (!j.ok) throw new Error(j.description ?? "Telegram не принял файл");
    messageId = j.result?.message_id ?? null;
  } else {
    const r = await httpFetch(`${API_ROOT()}/bot${s.secret.token}/sendMessage`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: chat.tgChatId, text: text.slice(0, 4000) }),
    }, { proxyUrl: tg.value.proxyUrl });
    const j = (await r.json()) as { ok: boolean; result?: { message_id: number }; description?: string; error_code?: number };
    if (!j.ok) {
      if (j.error_code === 403) await db.update(clientChat).set({ blocked: true }).where(eq(clientChat.id, chat.id));
      throw new Error(j.error_code === 403 ? "Клиент остановил бота — сообщение не доставлено" : j.description ?? "Telegram не принял сообщение");
    }
    messageId = j.result?.message_id ?? null;
  }
  await db.insert(clientChatMessage).values({ chatId: chat.id, direction: "out", text, documentId: documentId ?? null, tgMessageId: messageId, sentBy: userId });
  await db.update(clientChat).set({ lastMessageAt: new Date(), lastText: text.slice(0, 300) || "📎 файл", unread: 0 }).where(eq(clientChat.id, chat.id));
  if (chat.clientId) await logActivity({ clientId: chat.clientId, type: "telegram_out", summary: `Ответ в Telegram: ${text.slice(0, 200) || "файл"}`, refType: "client_chat", refId: chat.id, actorId: userId });
}


