import { cleanHeard } from "@/lib/voice/clean";
import { MAX_VOICE_BYTES, MAX_VOICE_SECONDS } from "@/lib/voice/limits";
import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Bot, GrammyError, InlineKeyboard, type Context } from "grammy";
import type { Message } from "grammy/types";
import { HttpsProxyAgent } from "https-proxy-agent";
import { and, asc, eq, gt, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, client, inboxItem, task, telegramAccount, telegramItemMessage, telegramLinkCode, user } from "@/db/schema";
import { ACTION_LABELS, CATEGORY_LABELS, type AiSuggestion } from "@/lib/ai/schema";
import { getSetting } from "@/lib/settings/store";
import { httpFetch } from "@/lib/integrations/http";
import { telegramGroupInput } from "@/lib/telegram/group-intake";
import { storeDocument } from "@/server/documents/service";
import { applySuggestion } from "@/server/inbox/apply";
import { createInboxItem } from "@/server/inbox/create";
import { appLink } from "@/server/notify";
import { transcribe } from "./transcribe";
import { offerCapture, registerMemory } from "./memory";
import { EXTRA_COMMANDS, registerExtra, voiceCaptureTarget } from "./extra";
import { handleVoice, voiceButton } from "./voice";
import { answerLogin, offerLogin } from "./login";
import { registerMiniApp, syncMenuButtons } from "./miniapp";
import { siteAddresses } from "@/server/network/addresses";

let bot: Bot | null = null;
let currentToken: string | null = null;
let currentProxy: string | null = null;

export function telegramBot() {
  return bot;
}

const API_ROOT = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
const linkOk = () => /^https:\/\//.test(process.env.APP_URL ?? "");
const fmtTime = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(d);

async function linkedUser(chatId: number) {
  const [row] = await db
    .select({ userId: telegramAccount.userId, name: user.name, banned: user.banned, role: user.role })
    .from(telegramAccount)
    .innerJoin(user, eq(user.id, telegramAccount.userId))
    .where(eq(telegramAccount.chatId, chatId));
  return row && !row.banned ? row : null;
}

async function downloadToTemp(token: string, fileId: string, proxy: string | null, name: string) {
  const info = await bot!.api.getFile(fileId);
  if (!info.file_path) throw new Error("Файл недоступен");
  const res = await httpFetch(`${API_ROOT}/file/bot${token}/${info.file_path}`, {}, { proxyUrl: proxy, timeoutMs: 120_000 });
  if (!res.ok || !res.body) throw new Error(`Не удалось скачать файл (${res.status})`);
  const dir = await mkdtemp(join(tmpdir(), "ryurik-tg-"));
  const path = join(dir, basename(name).replace(/[/\\\0]/g, "_").slice(0, 120) || "file");
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(path));
  return { path, dir };
}

function senderLabel(msg: Message, fallback: string) {
  const o = msg.forward_origin;
  if (!o) return fallback;
  if (o.type === "user") return `Переслано от ${[o.sender_user.first_name, o.sender_user.last_name].filter(Boolean).join(" ")}`;
  if (o.type === "hidden_user") return `Переслано от ${o.sender_user_name}`;
  if (o.type === "chat") return `Переслано из «${"title" in o.sender_chat ? o.sender_chat.title : "чата"}»`;
  if (o.type === "channel") return `Переслано из «${"title" in o.chat ? o.chat.title : "канала"}»`;
  return fallback;
}

// Albums arrive as separate messages: collect them for a moment and make one inbox item.
const albums = new Map<string, { ctx: Context; userId: string; docs: string[]; caption: string; timer: NodeJS.Timeout }>();

async function intake(ctx: Context, userId: string, userName: string, input: { text: string; documentIds: string[]; title?: string }) {
  const msg = ctx.message!;
  const text = input.text.trim();
  const title = input.title ?? (text ? text.split("\n")[0].slice(0, 120) : "Файлы из Telegram");
  const itemId = await createInboxItem({
    source: "telegram", sourceRef: `${msg.chat.id}:${msg.message_id}`, title, body: text, fromLabel: senderLabel(msg, userName),
    documentIds: input.documentIds, userId,
  });
  const ai = await getSetting("ai");
  const analyzing = ai.value.enabled && !!ai.secret.apiKey;
  const sent = await ctx.reply(analyzing ? "Принял. Разбираю… ⏳" : "Принял — сообщение во «Входящих» Рюрика.", { reply_parameters: { message_id: msg.message_id } });
  await db.insert(telegramItemMessage).values({ itemId, chatId: sent.chat.id, messageId: sent.message_id }).onConflictDoNothing();
}

function resultText(item: { title: string; status: string; aiError: string | null }, s: AiSuggestion | null, clientName: string | null) {
  if (item.status === "error") return `⚠️ Не удалось разобрать: ${esc(item.aiError ?? "ошибка")}\nСообщение ждёт во «Входящих».`;
  if (!s) return "Сообщение во «Входящих».";
  const lines = [`<b>${esc(CATEGORY_LABELS[s.category])}</b>${s.urgency === "high" ? " · срочно" : ""}`, esc(s.summary)];
  if (s.client.match === "existing" && clientName) lines.push(`Клиент: <b>${esc(clientName)}</b>`);
  if (s.client.match === "new" && s.client.name) lines.push(`Новый клиент: <b>${esc(s.client.name)}</b>`);
  for (const a of s.actions) lines.push(`• ${ACTION_LABELS[a.type]}: ${esc(a.title)}${a.date ? ` — ${a.date}${a.time ? ` ${a.time}` : ""}` : ""}`);
  return lines.join("\n");
}

/** Called by the worker after analysis of a Telegram-sourced item: edit the «Разбираю…» reply with the result + buttons. */
export async function reportInboxResult(itemId: string) {
  if (!bot) return { skipped: "no bot" };
  const [row] = await db
    .select({ item: inboxItem, clientName: client.name, chatId: telegramItemMessage.chatId, messageId: telegramItemMessage.messageId })
    .from(inboxItem)
    .innerJoin(telegramItemMessage, eq(telegramItemMessage.itemId, inboxItem.id))
    .leftJoin(client, eq(client.id, inboxItem.clientId))
    .where(eq(inboxItem.id, itemId));
  if (!row) return { skipped: "no message" };
  const s = row.item.ai as AiSuggestion | null;
  const kb = new InlineKeyboard();
  if (row.item.status === "suggested") kb.text("✅ Принять", `acc:${itemId}`).text("❌ Отклонить", `dis:${itemId}`);
  if (linkOk()) kb.row().url("Открыть в Рюрике", appLink(`/inbox/${itemId}`));
  const text = row.item.status === "done" ? `✅ Разобрано автоматически\n${resultText(row.item, s, row.clientName)}` : resultText(row.item, s, row.clientName);
  await bot.api.editMessageText(row.chatId, row.messageId, text, { parse_mode: "HTML", reply_markup: kb }).catch(async (e) => {
    if (e instanceof GrammyError && /not modified/.test(e.description)) return;
    await bot!.api.sendMessage(row.chatId, text, { parse_mode: "HTML", reply_markup: kb });
  });
  return { ok: true };
}

export async function sendNotification(userId: string, text: string, url?: string, buttons?: { text: string; data: string }[]) {
  if (!bot) return { skipped: "no bot" };
  const [acc] = await db.select({ chatId: telegramAccount.chatId }).from(telegramAccount).where(eq(telegramAccount.userId, userId));
  if (!acc) return { skipped: "not linked" };
  const link = url && /^https:\/\//.test(url) ? url : null;
  let kb: InlineKeyboard | undefined;
  if (buttons?.length || link) {
    kb = new InlineKeyboard();
    for (const b of buttons ?? []) kb.text(b.text, b.data);
    if (link) kb.row().url("Открыть в Рюрике", link);
  }
  await bot.api.sendMessage(acc.chatId, text + (url && !link ? `\n${url}` : ""), { parse_mode: "HTML", reply_markup: kb, link_preview_options: { is_disabled: true } });
  return { ok: true };
}

async function todayText(userId: string) {
  const start = sql`date_trunc('day', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'`;
  const end = sql`(date_trunc('day', now() at time zone 'Europe/Moscow') + interval '1 day') at time zone 'Europe/Moscow'`;
  const tasks = await db.select({ title: task.title, dueAt: task.dueAt, hasTime: task.dueHasTime, clientName: client.name })
    .from(task).leftJoin(client, eq(client.id, task.clientId))
    .where(and(eq(task.assigneeId, userId), eq(task.status, "open"), lt(task.dueAt, end as unknown as Date))).orderBy(asc(task.dueAt)).limit(30);
  const events = await db.select({ title: calendarEvent.title, startAt: calendarEvent.startAt, allDay: calendarEvent.allDay, clientName: client.name })
    .from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId))
    .where(and(sql`${userId} = any(${calendarEvent.attendeeIds})`, gt(calendarEvent.endAt, start as unknown as Date), lt(calendarEvent.startAt, end as unknown as Date)))
    .orderBy(asc(calendarEvent.startAt));
  if (!tasks.length && !events.length) return "На сегодня ничего не запланировано 🎉";
  const lines: string[] = [];
  if (events.length) {
    lines.push("<b>События</b>");
    for (const e of events) lines.push(`• ${e.allDay ? "весь день" : fmtTime(e.startAt)} — ${esc(e.title)}${e.clientName ? ` (${esc(e.clientName)})` : ""}`);
  }
  if (tasks.length) {
    lines.push("<b>Задачи</b>");
    const now = Date.now();
    for (const t of tasks) {
      const overdue = t.dueAt && t.dueAt.getTime() < now && !t.hasTime ? false : t.dueAt && t.dueAt.getTime() < now;
      lines.push(`• ${overdue ? "⚠️ " : ""}${esc(t.title)}${t.hasTime && t.dueAt ? ` — ${fmtTime(t.dueAt)}` : ""}${t.clientName ? ` (${esc(t.clientName)})` : ""}`);
    }
  }
  return lines.join("\n");
}

export { todayText };

/** Telegram → assistant (runs as a queue job so a long answer never blocks the bot). */
export async function answerAssistant(d: { userId: string; chatId: number; text: string; replyTo?: number }) {
  if (!bot) return { skipped: "no bot" };
  const [u] = await db.select({ id: user.id, name: user.name, role: user.role, banned: user.banned }).from(user).where(eq(user.id, d.userId));
  if (!u || u.banned) return { skipped: "user" };
  const { askAssistant, AssistantError } = await import("@/server/assistant/core");
  const { assistantChat } = await import("@/db/schema");
  const { desc: d2, gt: g2, like } = await import("drizzle-orm");
  // Follow-up questions within two hours continue the same conversation.
  const [recent] = await db.select({ id: assistantChat.id }).from(assistantChat)
    .where(and(eq(assistantChat.userId, u.id), like(assistantChat.title, "Telegram:%"), g2(assistantChat.updatedAt, new Date(Date.now() - 2 * 3_600_000))))
    .orderBy(d2(assistantChat.updatedAt)).limit(1);
  try {
    const r = await askAssistant({ me: { id: u.id, name: u.name, role: u.role ?? "manager" }, chatId: recent?.id ?? null, message: d.text });
    if (!recent) await db.update(assistantChat).set({ title: `Telegram: ${d.text.slice(0, 70)}` }).where(eq(assistantChat.id, r.chatId));
    const plain = r.answer.length > 3500 ? `${r.answer.slice(0, 3500)}…` : r.answer;
    const attr = (v: string) => esc(v).replace(/"/g, "&quot;");
    const html = esc(plain)
      .replace(/\*\*([^*<>]+)\*\*/g, "<b>$1</b>")
      .replace(/\[([^\]]+)\]\((\/[a-z][^)\s"]*)\)/g, (_m, t: string, path: string) => (linkOk() ? `<a href="${attr(appLink(path))}">${t}</a>` : t));
    const extra = r.proposals.length ? `\n\n💡 Предложений: ${r.proposals.length} — подтвердите в Рюрике → Помощник` : "";
    const reply = d.replyTo ? { message_id: d.replyTo, allow_sending_without_reply: true } : undefined;
    try {
      await bot.api.sendMessage(d.chatId, html + extra, { parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_parameters: reply });
    } catch {
      // Telegram rejected the markup — the answer is still worth delivering as plain text.
      await bot.api.sendMessage(d.chatId, (plain + extra).slice(0, 4000), { link_preview_options: { is_disabled: true }, reply_parameters: reply });
    }
    return { ok: true };
  } catch (e) {
    const msg = e instanceof AssistantError ? e.message : "Не получилось ответить, попробуйте позже.";
    await bot.api.sendMessage(d.chatId, msg).catch(() => undefined);
    return { error: (e as Error).message };
  }
}

function buildBot(token: string, proxy: string | null) {
  const b = new Bot(token, {
    client: { apiRoot: API_ROOT, ...(proxy ? { baseFetchConfig: { agent: new HttpsProxyAgent(proxy), compress: true } } : {}) },
  });

  const groups = b.chatType(["group", "supergroup"]);
  groups.command("chatid", async (ctx) => {
    if (ctx.senderChat || !ctx.from || (await linkedUser(ctx.from.id))?.role !== "admin") return;
    await ctx.reply(String(ctx.chat.id));
  });
  groups.command(["remember", "task"], async (ctx) => {
    if (ctx.senderChat || !ctx.from) return;
    const u = await linkedUser(ctx.from.id);
    if (u?.role !== "admin") return;
    const settings = (await getSetting("telegram")).value;
    if (!settings.intakeEnabled || !settings.intakeGroupIds.includes(String(ctx.chat.id))) return;
    const [tf] = await db.select({ twoFactorEnabled: user.twoFactorEnabled }).from(user).where(eq(user.id, u.userId));
    const { mustEnroll2fa } = await import("@/lib/auth/policy");
    if (!tf || await mustEnroll2fa(tf)) return;
    const reply = ctx.message?.reply_to_message;
    const body = reply?.chat.id === ctx.chat.id ? reply.text ?? reply.caption : undefined;
    const kind = /^\/task(?:@|\s|$)/i.test(ctx.message?.text ?? "") ? "task" : "note";
    const name = ctx.match.trim();
    if (!body?.trim()) {
      return void await ctx.api.sendMessage(ctx.from.id, `Ответьте на текст или подпись в группе командой /remember@${ctx.me.username} или /task@${ctx.me.username} [клиент].`);
    }
    await offerCapture(ctx, u, kind, name, body, String(ctx.chat.id));
  });
  groups.on(["message", "edited_message"], async (ctx) => {
    const settings = (await getSetting("telegram")).value;
    if (!settings.intakeEnabled) return;
    const msg=ctx.msg;
    let input=telegramGroupInput(msg, settings.intakeGroupIds, ctx.update.update_id);
    const audio=msg.voice??msg.audio;
    if(audio && settings.transcribeVoice && settings.groupVoice && audio.duration<=MAX_VOICE_SECONDS &&
        (audio.file_size??0)<=MAX_VOICE_BYTES && !msg.caption_entities?.some(e=>e.type==="bot_command"&&e.offset===0) &&
        telegramGroupInput({...msg,text:"Голосовое сообщение"},settings.intakeGroupIds)){
      try {
        const tmp=await downloadToTemp(token,audio.file_id,proxy,"group-audio.ogg");
        try{
          const text=cleanHeard(await transcribe(tmp.path,settings.whisperModel,settings.whisperDevice,{uploadedRecording:true}));
          if(text) input=telegramGroupInput({...msg,text:[msg.caption,text].filter(Boolean).join("\n")},settings.intakeGroupIds, ctx.update.update_id);
        }finally{await rm(tmp.dir,{recursive:true,force:true});}
      }catch{console.warn("Telegram: group voice transcription unavailable");}
    }
    if (input) await createInboxItem({
      ...input, analyze: !settings.manualGroupIds.includes(String(msg.chat.id)),
    });
  });

  b.command("start", async (ctx) => {
    if (ctx.chat.type !== "private") return void ctx.reply("Подключать Telegram можно только в личном чате с ботом.");
    const code = ctx.match?.trim();
    if (code?.startsWith("login_")) {
      const id = code.slice(6);
      const offer = await offerLogin(ctx.chat.id, id);
      if (!offer.options) return void ctx.reply(offer.text);
      const kb = new InlineKeyboard();
      for (const n of offer.options) kb.text(String(n), `lg:${id}:${n}`);
      return void ctx.reply(offer.text, { reply_markup: kb.row().text("Это не я", `lg:${id}:no`) });
    }
    if (code) {
      const [row] = await db.select().from(telegramLinkCode).where(eq(telegramLinkCode.code, code));
      if (!row || row.expiresAt < new Date()) return void ctx.reply("Код устарел. Получите новую ссылку в Рюрике: Настройки → Профиль → Telegram.");
      const [target] = await db.select({ banned: user.banned }).from(user).where(eq(user.id, row.userId));
      if (!target || target.banned) return void ctx.reply("Учётная запись отключена. Обратитесь к администратору.");
      // A link sent by someone else must not quietly move this chat to their account.
      const current = await linkedUser(ctx.chat.id);
      if (current && current.userId !== row.userId) return void ctx.reply(`Этот Telegram уже привязан к учётной записи «${current.name}». Если это нужно изменить, сначала отключите его: Настройки → Профиль → Telegram.`);
      const [previous] = await db.select({ chatId: telegramAccount.chatId }).from(telegramAccount).where(eq(telegramAccount.userId, row.userId));
      if (previous && previous.chatId !== ctx.chat.id) {
        await ctx.api.sendMessage(previous.chatId, "⚠️ К вашей учётной записи в Рюрике привязан другой Telegram, этот отключён. Если это сделали не вы, сообщите администратору.").catch(() => undefined);
      }
      await db.delete(telegramAccount).where(eq(telegramAccount.chatId, ctx.chat.id));
      await db.insert(telegramAccount).values({ userId: row.userId, chatId: ctx.chat.id, username: ctx.from?.username, firstName: ctx.from?.first_name })
        .onConflictDoUpdate({ target: telegramAccount.userId, set: { chatId: ctx.chat.id, username: ctx.from?.username, firstName: ctx.from?.first_name, linkedAt: new Date() } });
      await db.delete(telegramLinkCode).where(eq(telegramLinkCode.userId, row.userId));
      await syncMenuButtons(ctx.api, row.userId).catch(() => undefined);
      const [u] = await db.select({ name: user.name }).from(user).where(eq(user.id, row.userId));
      // The link also opens the door to the web app, so the owner and (for invitations) the admins are told.
      const who = `${ctx.from?.first_name ?? ""}${ctx.from?.username ? ` (@${ctx.from.username})` : ""}`;
      const { notifyUsers, adminIds } = await import("@/server/notify");
      const invite = code.startsWith("inv");
      await notifyUsers(invite ? await adminIds() : [row.userId], "assigned",
        `🔗 К учётной записи «${esc(u?.name ?? "")}» привязан Telegram: ${esc(who)}${invite ? " (по приглашению)" : ""}`, invite ? "/settings/users" : "/settings").catch(() => undefined);
      const office = siteAddresses().filter((a) => a.kind === "lan").map((a) => a.url);
      const where = [office.length ? `${office.join(" или ")} (в офисной сети)` : "", `${process.env.APP_URL ?? ""} (по VPN)`].filter(Boolean).join("\n");
      const site = (await getSetting("telegram")).value.webLogin ? `\n\nВход на сайт → «Войти через Telegram»:\n${where}` : "";
      return void ctx.reply(`Готово, ${u?.name ?? ""}! Telegram подключён к Рюрику.${site}\n\nПрисылайте сюда текст, голосовые, фото и файлы о клиентах — я разберу и разложу по карточкам. Команды: /task — поставить задачу, /today — дела на сегодня, /help — все возможности.`);
    }
    const linked = await linkedUser(ctx.chat.id);
    return void ctx.reply(linked ? "Вы уже подключены. /help — что я умею." : "Это бот Рюрика. Чтобы подключиться, откройте Рюрик → Настройки → Профиль → «Подключить Telegram».");
  });

  b.command("help", async (ctx) => {
    const ai = await getSetting("ai");
    const ask = ai.value.enabled && !!ai.secret.apiKey && ai.value.assistantEnabled;
    const admin = ctx.chat ? (await linkedUser(ctx.chat.id))?.role === "admin" : false;
    return void ctx.reply([
    "Что я умею:",
    "• Пришлите текст, голосовое, фото, документ или перешлите сообщение — я создам запись во «Входящих» и предложу клиента и действия.",
    "• /task позвонить Ромашке завтра в 15:00 — поставить задачу (дата и клиент берутся из текста)",
    "• /today — дела на сегодня, /week — на неделю",
    "• /remember Ромашка | Счета отправлять Анне — сохранить факт после подтверждения",
    "• /memory Ромашка — память клиента, новые задачи и заметки",
    ...(admin ? [`• В подключённой группе ответьте на сообщение: /remember@${ctx.me.username} или /task@${ctx.me.username}. Клиента для записи можно выбрать здесь.`] : []),
    "• /client название — карточка клиента с кнопками «Задача» и «Заметка»",
    "• /debts — кто сколько должен, /chats — сообщения клиентов без ответа",
    ...(admin ? ["• /app — приложение руководителя: сегодня, задачи, календарь, клиенты"] : []),
    "• 🎙 Голосом: «поставь задачу…», «напомни…», «запиши консультацию с … завтра в 11», «провёл консультацию с …, час, обсудили…», «заметка по …», «покажи клиента …», «что на сегодня», «кто должен», «подскажи…»",
    "• Уведомления о письмах, задачах и встречах настраиваются в профиле Рюрика.",
        ...(ask ? ["• ? вопрос (или /ask вопрос) — спросить помощника: «? кто должен больше всех», «? что с Ромашкой»"] : []),
    ].join("\n"));
  });

  // Before the access check below: signing in must work even while two-factor enrolment is still required.
  b.callbackQuery(/^lg:([A-Za-z0-9_-]{16}):(\d{2}|no)$/, async (ctx) => {
    if (ctx.chat?.type !== "private") return;
    const r = await answerLogin(ctx.chat.id, ctx.match[1], ctx.match[2]);
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(r.text).catch(() => undefined);
  });

  b.use(async (ctx, next) => {
    if (!ctx.chat || ctx.chat.type !== "private") return;
    if (ctx.message?.text?.startsWith("/start")) return next();
    const u = await linkedUser(ctx.chat.id);
    if (!u) return void ctx.reply("Сначала подключите Telegram: Рюрик → Настройки → Профиль → «Подключить Telegram».");
    const [tf] = await db.select({ twoFactorEnabled: user.twoFactorEnabled }).from(user).where(eq(user.id, u.userId));
    const { mustEnroll2fa } = await import("@/lib/auth/policy");
    if (await mustEnroll2fa(tf ?? {})) return void ctx.reply("Администратор требует двухфакторный вход. Включите его в Рюрике: Настройки → Безопасность.");
    (ctx as Context & { ryurik?: typeof u }).ryurik = u;
    return next();
  });
  const me = (ctx: Context) => (ctx as Context & { ryurik: { userId: string; name: string; role: string | null } }).ryurik;

  b.command("today", async (ctx) => ctx.reply(await todayText(me(ctx).userId), { parse_mode: "HTML" }));
  registerMemory(b, me);
  registerExtra(b, me);
  registerMiniApp(b, me);

  b.callbackQuery(/^v:(ok|in|no):/, async (ctx) => {
    const u = me(ctx);
    await voiceButton(ctx, { userId: u.userId, name: u.name, role: u.role }, ctx.callbackQuery.data, async (text) => {
      await createInboxItem({ source: "telegram", sourceRef: `${ctx.chat!.id}:${ctx.callbackQuery.message?.message_id}`, title: `🎙 ${text.slice(0, 100)}`, body: text, fromLabel: u.name, userId: u.userId, documentIds: [] });
    });
  });

  const askViaQueue = async (ctx: Context, question: string) => {
    if (!question) return void ctx.reply("Напишите вопрос после знака «?», например: ? какие счета просрочены");
    await ctx.replyWithChatAction("typing").catch(() => undefined);
    const { enqueue } = await import("@/lib/queue");
    await enqueue("assistant.telegram", { userId: me(ctx).userId, chatId: ctx.chat!.id, text: question, replyTo: ctx.message?.message_id }, { attempts: 1 });
  };
  b.command("ask", (ctx) => askViaQueue(ctx, ctx.match?.trim() ?? ""));
  b.hears(/^\s*[?？]\s*([\s\S]*)$/, (ctx) => askViaQueue(ctx, (ctx.match as RegExpMatchArray)[1]?.trim() ?? ""));

  b.on("callback_query:data", async (ctx) => {
    const [cmd, itemId] = ctx.callbackQuery.data.split(":");
    const u = me(ctx);
    if (u.role === "observer") return void ctx.answerCallbackQuery({ text: "Роль «Наблюдатель» — только просмотр" });
    const { canSeeInboxItem } = await import("@/server/inbox/queries");
    if (!/^[0-9a-f-]{36}$/.test(itemId ?? "") || !(await canSeeInboxItem({ id: u.userId, role: u.role ?? "manager" }, itemId))) return void ctx.answerCallbackQuery({ text: "Нет доступа" });
    const [item] = await db.select().from(inboxItem).where(eq(inboxItem.id, itemId));
    if (!item || !["suggested", "new", "error"].includes(item.status)) return void ctx.answerCallbackQuery({ text: "Уже разобрано" });
    if (cmd === "acc" && item.ai) {
      const s = item.ai as AiSuggestion;
      const r = await applySuggestion(itemId, s, { userId: u.userId, actionIndexes: s.actions.map((_, i) => i), actor: { id: u.userId, role: u.role ?? "manager" } }).catch(() => null);
      if (!r) return void ctx.answerCallbackQuery({ text: "Уже разобрано" });
      await ctx.answerCallbackQuery({ text: "Готово" });
      await ctx.editMessageText(`✅ Принято${r.created.length ? `: ${r.created.join(", ")}` : ""}`).catch(() => undefined);
    } else if (cmd === "dis") {
      await db.update(inboxItem).set({ status: "dismissed", processedBy: u.userId, processedAt: new Date() })
        .where(and(eq(inboxItem.id, itemId), sql`${inboxItem.status} <> 'done'`));
      await ctx.answerCallbackQuery({ text: "Отклонено" });
      await ctx.editMessageText("❌ Отклонено").catch(() => undefined);
    } else await ctx.answerCallbackQuery();
  });

  b.on("message", async (ctx) => {
    const tg = (await getSetting("telegram")).value;
    if (!tg.intakeEnabled) return void ctx.reply("Приём сообщений в Рюрик сейчас выключен администратором.");
    const u = me(ctx);
    const msg = ctx.message;
    // Observers may still ask by voice; everything else they send would add data.
    if (u.role === "observer" && !(msg.voice && tg.voiceCommands)) return void ctx.reply("У вас роль «Наблюдатель»: можно спрашивать (? вопрос, /today, голосом), но не добавлять данные.");
    const caption = msg.caption ?? "";
    const token = currentToken!;
    try {
      if (msg.text) {
        if (msg.text.startsWith("/")) return void ctx.reply("Не знаю такой команды. /help");
        return void (await intake(ctx, u.userId, u.name, { text: msg.text, documentIds: [] }));
      }
      if (msg.voice || msg.audio || msg.video_note) {
        const f = msg.voice ?? msg.audio ?? msg.video_note!;
        const tmp = await downloadToTemp(token, f.file_id, currentProxy, msg.voice ? "voice.oga" : msg.audio?.file_name ?? "audio");
        try {
          let heard = "";
          let failed = "";
          if (tg.transcribeVoice) {
            await ctx.replyWithChatAction("typing");
            heard = await transcribe(tmp.path, tg.whisperModel, tg.whisperDevice).catch((e) => { failed = `(не удалось распознать речь: ${(e as Error).message})`; return ""; });
          }
          // Your own voice message can be a command; a forwarded one is information about a client.
          if (heard && tg.voiceCommands && msg.voice && !msg.forward_origin && !caption) {
            if (msg.reply_to_message) {
              const target = await voiceCaptureTarget(ctx.chat.id, msg.reply_to_message.message_id, u.userId);
              if (target) return void await offerCapture(ctx, u, target.kind, "", heard, undefined, target.clientId);
            }
            if (await handleVoice(ctx, u, heard, todayText)) return;
          }
          if (u.role === "observer") return void ctx.reply("Не понял команду. Наблюдателю доступны вопросы: «что на сегодня», «покажи клиента …».");
          const docId = await storeDocument({ stream: (await import("node:fs")).createReadStream(tmp.path), filename: msg.voice ? `Голосовое ${new Date().toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}.ogg` : msg.audio?.file_name ?? "audio", mime: (f as { mime_type?: string }).mime_type ?? "audio/ogg", userId: u.userId, source: "telegram" });
          const text = [caption, heard || failed].filter(Boolean).join("\n");
          return void (await intake(ctx, u.userId, u.name, { text, documentIds: [docId], title: text ? `🎙 ${text.slice(0, 100)}` : "Голосовое сообщение" }));
        } finally {
          await rm(tmp.dir, { recursive: true, force: true });
        }
      }
      const file = msg.photo ? { id: msg.photo.at(-1)!.file_id, name: `Фото ${msg.message_id}.jpg`, mime: "image/jpeg" }
        : msg.document ? { id: msg.document.file_id, name: msg.document.file_name ?? "файл", mime: msg.document.mime_type ?? null }
          : msg.video ? { id: msg.video.file_id, name: msg.video.file_name ?? `Видео ${msg.message_id}.mp4`, mime: msg.video.mime_type ?? "video/mp4" }
            : null;
      if (!file) return void ctx.reply("Такой тип сообщения пока не поддерживаю. Пришлите текст, голосовое, фото или файл.");
      const tmp = await downloadToTemp(token, file.id, currentProxy, file.name.replace(/[/\\]/g, "_"));
      let docId: string;
      try {
        docId = await storeDocument({ stream: (await import("node:fs")).createReadStream(tmp.path), filename: file.name, mime: file.mime, userId: u.userId, source: "telegram" });
      } finally {
        await rm(tmp.dir, { recursive: true, force: true });
      }
      if (msg.media_group_id) {
        const key = `${msg.chat.id}:${msg.media_group_id}`;
        const prev = albums.get(key);
        if (prev) clearTimeout(prev.timer);
        const entry = prev ?? { ctx, userId: u.userId, docs: [] as string[], caption: "", timer: undefined as unknown as NodeJS.Timeout };
        entry.docs.push(docId);
        if (caption) entry.caption = caption;
        entry.timer = setTimeout(() => {
          albums.delete(key);
          void intake(entry.ctx, entry.userId, u.name, { text: entry.caption, documentIds: entry.docs, title: entry.caption ? undefined : `Альбом: ${entry.docs.length} файла(ов)` });
        }, 1500);
        albums.set(key, entry);
        return;
      }
      await intake(ctx, u.userId, u.name, { text: caption, documentIds: [docId], title: caption ? undefined : file.name });
    } catch (e) {
      console.error("telegram intake failed", e);
      await ctx.reply(`Не получилось сохранить: ${(e as Error).message}`).catch(() => undefined);
    }
  });

  b.catch((err) => console.error("telegram bot error", err.message));
  return b;
}

/** Start/restart the bot whenever the token or proxy in settings changes. Safe to call repeatedly. */
export async function syncTelegramBot() {
  const tg = await getSetting("telegram");
  const token = tg.secret.token ?? null;
  const proxy = tg.value.proxyUrl || null;
  if (token === currentToken && proxy === currentProxy) return;
  if (bot) {
    await bot.stop().catch(() => undefined);
    bot = null;
  }
  currentToken = token;
  currentProxy = proxy;
  if (!token) return console.log("telegram: no token, bot stopped");
  bot = buildBot(token, proxy);
  await bot.api.setMyCommands([
    { command: "today", description: "Задачи и события на сегодня" },
    ...EXTRA_COMMANDS,
    { command: "ask", description: "Спросить помощника по базе" },
    { command: "help", description: "Что умеет бот" },
  ]).catch((e) => console.error("setMyCommands failed", e.message));
  await syncMenuButtons(bot.api).catch((e) => console.error("menu buttons failed", (e as Error).message));
  void bot.start({ drop_pending_updates: false, allowed_updates: ["message", "edited_message", "callback_query"], onStart: (i) => console.log(`telegram: @${i.username} polling`) })
    .catch((e) => console.error("telegram polling stopped", e.message));
}
