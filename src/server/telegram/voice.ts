import { randomUUID } from "node:crypto";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, asc, desc, eq, gte, inArray, isNull, lte, or } from "drizzle-orm";
import { InlineKeyboard, type Context } from "grammy";
import { z } from "zod";
import { db } from "@/db";
import { client, consultation, consultationType, note, task } from "@/db/schema";
import { createMasker, passthrough, unmaskDeep } from "@/lib/ai/mask";
import { formatMinutes } from "@/lib/consulting/labels";
import { escHtml as esc } from "@/lib/html";
import { anthropicClient } from "@/lib/integrations/anthropic";
import { enqueue } from "@/lib/queue";
import { redis } from "@/lib/redis";
import { parseTaskText } from "@/lib/ru-date";
import { bestMention, stripMention } from "@/lib/ru-names";
import { getSetting } from "@/lib/settings/store";
import { moscowToUtc } from "@/lib/validation/crm";
import { parseDuration, parseVoice, type VoiceIntent } from "@/lib/voice/rules";
import { logActivity } from "@/server/activity";
import { consultationTypes, createConsultation, finishConsultation } from "@/server/consulting/service";
import { ownerScope } from "@/server/scope";
import { clientSummary, debtsText, weekText, type BotUser } from "./extra";

type Command = {
  intent: VoiceIntent; clientId: string | null; clientName: string | null; title: string;
  date: string | null; time: string | null; durationMin: number | null;
  /** The planned session a «провёл консультацию» closes; null records a new one. */
  targetId?: string | null; typeId?: string | null;
};
type Pending = { userId: string; heard: string; cmd: Command };

const html = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };
const key = (id: string) => `ryurik:tg:voice:${id}`;
const mskDate = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(d);
const human = (date: string) => date.split("-").reverse().join(".");

async function clientsFor(u: BotUser) {
  const owner = await ownerScope({ id: u.userId, role: u.role ?? "manager" });
  return db.select({ id: client.id, name: client.name }).from(client)
    .where(and(isNull(client.deletedAt), owner ? eq(client.ownerId, owner) : undefined)).orderBy(asc(client.name)).limit(3000);
}

const aiSchema = z.object({
  intent: z.enum(["task", "consultation", "consultation_done", "note", "client", "today", "week", "debts", "chats", "ask", "unknown"])
    .describe("unknown — это не команда помощнику, а рассказ или пересказ разговора, который надо разобрать"),
  client: z.string().nullable().describe("название клиента ТОЧНО как в списке, если он упомянут"),
  title: z.string().describe("для задачи — что сделать; для консультации — тема; для заметки и итогов — сам текст; для вопроса — вопрос"),
  date: z.string().nullable().describe("YYYY-MM-DD (Москва)"),
  time: z.string().nullable().describe("HH:MM"),
  durationMin: z.number().nullable(),
});

/** Interpret a spoken phrase: with Claude when a key is set, otherwise (or if it fails) by rules. */
export async function interpretVoice(u: BotUser, heard: string): Promise<Command> {
  const clients = await clientsFor(u);
  const ai = await getSetting("ai");
  const p = parseVoice(heard);
  if (p.intent !== "note" && ai.value.enabled && ai.secret.apiKey) {
    try {
      const masker = ai.value.maskPii ? createMasker() : passthrough;
      const now = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
      const res = await anthropicClient(ai.secret.apiKey, ai.value.proxyUrl).beta.messages.parse({
        model: ai.value.model, max_tokens: 1000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
        output_config: { effort: "low", format: betaZodOutputFormat(aiSchema) },
        system: `Ты разбираешь голосовые команды консультанта в CRM. Сейчас ${now} (Москва, ${mskDate(new Date())}). Текст распознан из речи и может содержать ошибки в названиях — сопоставляй с клиентами из списка по звучанию. Список клиентов: ${masker.mask(JSON.stringify(clients.slice(0, 600).map((c) => c.name)))}`,
        messages: [{ role: "user", content: masker.mask(heard) }],
      });
      if (res.stop_reason !== "refusal" && res.parsed_output) {
        const r = unmaskDeep(res.parsed_output, masker);
        const exact = clients.filter((c) => c.name === r.client);
        const found = exact.length === 1 ? exact[0] : r.client && !exact.length ? bestMention(r.client, clients) : null;
        return {
          intent: r.intent, clientId: found?.id ?? null, clientName: found?.name ?? null, title: r.title,
          date: r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null, time: r.time && /^\d{2}:\d{2}$/.test(r.time) ? r.time : null,
          durationMin: r.durationMin && r.durationMin >= 5 && r.durationMin <= 1440 ? Math.round(r.durationMin) : null,
        };
      }
    } catch (e) {
      console.error("voice interpret: falling back to rules", (e as Error).message);
    }
  }
  const found = bestMention(p.rest, clients);
  const when = parseTaskText(p.rest);
  let title = p.rest;
  if (p.intent === "consultation" || p.intent === "task") title = when.title;
  if (found && (p.intent === "consultation" || p.intent === "consultation_done" || p.intent === "note")) title = stripMention(title, found.name);
  return {
    intent: p.intent, clientId: found?.id ?? null, clientName: found?.name ?? null, title,
    date: p.intent === "note" ? null : when.date, time: p.intent === "note" ? null : when.time, durationMin: p.durationMin ?? (p.intent === "consultation_done" ? parseDuration(heard).minutes : null),
  };
}

const READ_ONLY_INTENTS: VoiceIntent[] = ["client", "today", "week", "debts", "chats", "ask"];

function describe(cmd: Command) {
  const lines: string[] = [];
  if (cmd.clientName) lines.push(`🏢 ${esc(cmd.clientName)}`);
  if (cmd.date) lines.push(`🗓 ${human(cmd.date)}${cmd.time ? ` в ${cmd.time}` : ""}`);
  else if (cmd.time) lines.push(`🕒 ${cmd.time}`);
  if (cmd.durationMin) lines.push(`⏱ ${formatMinutes(cmd.durationMin)}`);
  return lines.join("\n");
}

/**
 * Handle a voice message as a command. Returns false when it is not one (the caller then puts it into «Входящие»).
 * Anything that creates records is shown back first and waits for a button.
 */
export async function handleVoice(ctx: Context, u: BotUser, heard: string, todayText: (userId: string) => Promise<string>): Promise<boolean> {
  const cmd = await interpretVoice(u, heard);
  if (cmd.intent === "unknown") return false;
  const quote = `🎙 <i>${esc(heard.slice(0, 600))}</i>`;
  const say = (text: string, extra: object = {}) => ctx.reply(`${quote}\n\n${text}`.slice(0, 4000), { ...html, ...extra });

  if (READ_ONLY_INTENTS.includes(cmd.intent)) {
    if (cmd.intent === "today") await say(await todayText(u.userId));
    else if (cmd.intent === "week") await say(await weekText(u.userId));
    else if (cmd.intent === "debts") await say(await debtsText(u));
    else if (cmd.intent === "chats") {
      const { listChats } = await import("@/server/clientbot/queries");
      const rows = (await listChats({ box: "open", meId: u.userId, scopeOwner: await ownerScope({ id: u.userId, role: u.role ?? "manager" }) })).filter((c) => c.unread > 0);
      await say(rows.length ? rows.slice(0, 10).map((c) => `💬 <b>${esc(c.clientName ?? c.name)}</b>: ${esc((c.lastText ?? "").slice(0, 120))}`).join("\n") : "Непрочитанных сообщений от клиентов нет.");
    } else if (cmd.intent === "client") {
      const s = cmd.clientId ? await clientSummary(u, cmd.clientId) : null;
      if (s) await say(s.text, { reply_markup: s.keyboard });
      else await say("Не понял, какой клиент. Скажите название или напишите /client Название.");
    } else {
      await enqueue("assistant.telegram", { userId: u.userId, chatId: ctx.chat!.id, text: cmd.title || heard, replyTo: ctx.message?.message_id }, { attempts: 1 });
      await say("Ищу ответ…");
    }
    return true;
  }

  if (u.role === "observer") {
    await say("У вас роль «Наблюдатель» — записывать нельзя.");
    return true;
  }
  if ((cmd.intent === "consultation" || cmd.intent === "consultation_done" || cmd.intent === "note") && !cmd.clientId) {
    // Without a known client nothing can be recorded — keep the words, a person will sort them out.
    await say("Не понял, с каким клиентом. Сохраняю во «Входящие».");
    return false;
  }
  let head = "";
  let ok = "✅ Создать";
  if (cmd.intent === "task") {
    if (cmd.time && !cmd.date) cmd.date = mskDate(new Date());
    cmd.title = (cmd.title.trim() || "Задача").slice(0, 300);
    cmd.title = cmd.title[0].toUpperCase() + cmd.title.slice(1);
    head = `Поставить задачу: <b>${esc(cmd.title)}</b>`;
  }
  else if (cmd.intent === "note") head = `Добавить заметку: <b>${esc(cmd.title.slice(0, 500))}</b>`;
  else if (cmd.intent === "consultation") {
    if (!cmd.date) cmd.date = mskDate(new Date());
    if (!cmd.time) cmd.time = "10:00";
    head = `Записать консультацию: <b>${esc(cmd.title || "Консультация")}</b>\n${await defaultType(cmd)}`;
    ok = "✅ Записать";
  } else {
    // Say exactly which record will change, so nothing is written off twice by mistake.
    if (cmd.date && cmd.date > mskDate(new Date())) cmd.date = null;
    const target = await heldTarget(u, cmd);
    const said = cmd.title ? `\n${esc(cmd.title.slice(0, 800))}` : "";
    if (target.planned) {
      cmd.targetId = target.planned.id;
      head = `Отметить проведённой: <b>${esc(target.planned.topic)}</b>, ${when(target.planned.startAt)}${said}`;
      ok = "✅ Отметить";
    } else if (target.held) {
      head = `⚠️ Уже отмечена: <b>${esc(target.held.topic)}</b>, ${when(target.held.startAt)}. Записать ещё одну?\n${await defaultType(cmd)}${said}`;
      ok = "➕ Записать ещё одну";
    } else {
      head = `Записать проведённую консультацию (в плане её не было)\n${await defaultType(cmd)}${said}`;
      ok = "✅ Записать";
    }
  }
  const id = randomUUID().slice(0, 18);
  await redis().set(key(id), JSON.stringify({ userId: u.userId, heard, cmd } satisfies Pending), "EX", 86_400);
  await say(`${head}\n${describe(cmd)}`, { reply_markup: new InlineKeyboard().text(ok, `v:ok:${id}`).text("📥 Во Входящие", `v:in:${id}`).text("✖", `v:no:${id}`) });
  return true;
}

const when = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(d);

/** A session needs a type to get a price: take the first active one and name it in the preview. */
async function defaultType(cmd: Command) {
  const [type] = await consultationTypes(true);
  cmd.typeId = type?.id ?? null;
  return type ? `Тип «${esc(type.name)}», ${new Intl.NumberFormat("ru-RU").format(Number(type.price))} ₽` : "Без цены: типы консультаций не заведены";
}

/** The session «провёл консультацию» is about: on the named day, otherwise within the last three days. */
async function heldTarget(u: BotUser, cmd: Command) {
  const mine = and(eq(consultation.clientId, cmd.clientId!), eq(consultation.consultantId, u.userId));
  const today = mskDate(new Date());
  const day = (date: string) => [gte(consultation.startAt, moscowToUtc(date, "00:00")), lte(consultation.startAt, moscowToUtc(date, "23:59"))];
  const [planned] = await db.select().from(consultation).where(and(
    mine, eq(consultation.status, "planned"),
    ...(cmd.date ? day(cmd.date) : [gte(consultation.startAt, new Date(Date.now() - 3 * 86_400_000)), lte(consultation.startAt, new Date(Date.now() + 3_600_000))]),
  )).orderBy(desc(consultation.startAt)).limit(1);
  if (planned) return { planned, held: null };
  // Without a date: today or the last 12 hours — a session recorded just before midnight is still «already recorded» after it.
  const when = cmd.date ? and(...day(cmd.date)) : or(and(...day(today)), gte(consultation.startAt, new Date(Date.now() - 12 * 3_600_000)));
  const [held] = await db.select().from(consultation).where(and(mine, inArray(consultation.status, ["done", "no_show"]), when)).orderBy(desc(consultation.startAt)).limit(1);
  return { planned: null, held: held ?? null };
}

async function recordHeld(u: BotUser, cmd: Command) {
  let target: typeof consultation.$inferSelect | undefined;
  if (cmd.targetId) {
    [target] = await db.select().from(consultation).where(and(eq(consultation.id, cmd.targetId), eq(consultation.status, "planned")));
    if (!target) return null;
  }
  const [type] = cmd.typeId ? await db.select().from(consultationType).where(eq(consultationType.id, cmd.typeId)) : [];
  const durationMin = cmd.durationMin ?? target?.durationMin ?? type?.durationMin ?? 60;
  if (!target) {
    const past = cmd.date && cmd.date < mskDate(new Date());
    const startAt = past ? moscowToUtc(cmd.date!, cmd.time ?? "12:00") : new Date(Date.now() - durationMin * 60_000);
    target = await createConsultation({ clientId: cmd.clientId!, consultantId: u.userId, typeId: type?.id ?? null, startAt, durationMin }, u.userId);
  }
  return finishConsultation(target.id, { status: "done", summary: cmd.title || null, durationMin }, u.userId);
}

/** Buttons under a voice command. `toInbox` hands the words over to the ordinary intake. */
export async function voiceButton(ctx: Context, u: BotUser, data: string, toInbox: (text: string) => Promise<void>) {
  const [, action, id] = data.split(":");
  // getdel: a double press runs the command once.
  const raw = await redis().getdel(key(id)).catch(() => null);
  const p = raw ? (JSON.parse(raw) as Pending) : null;
  if (!p || p.userId !== u.userId) return void ctx.answerCallbackQuery({ text: "Команда устарела — повторите" });
  const done = async (text: string) => {
    await ctx.answerCallbackQuery().catch(() => undefined);
    await ctx.editMessageText(text.slice(0, 4000), html).catch(() => undefined);
  };
  if (action === "no") return done("Отменено");
  if (action === "in") {
    await toInbox(p.heard);
    return done("Сохранил во «Входящие»");
  }
  if (u.role === "observer") return done("У вас роль «Наблюдатель» — записывать нельзя.");
  const cmd = p.cmd;
  // Re-check access at press time.
  if (cmd.clientId && !(await clientsFor(u)).some((c) => c.id === cmd.clientId)) return done("Клиент недоступен");
  const whenText = cmd.date ? `\n🗓 ${human(cmd.date)}${cmd.time ? ` в ${cmd.time}` : ""}` : "";
  if (cmd.intent === "task") {
    // Created exactly as previewed: no second reading of the words, no second client lookup.
    const [t] = await db.insert(task).values({
      title: cmd.title, dueAt: cmd.date ? moscowToUtc(cmd.date, cmd.time ?? "23:59") : null, dueHasTime: !!(cmd.date && cmd.time),
      assigneeId: u.userId, createdBy: u.userId, clientId: cmd.clientId,
    }).returning({ id: task.id });
    if (cmd.clientId) await logActivity({ clientId: cmd.clientId, type: "task_created", summary: cmd.title, refType: "task", refId: t.id, actorId: u.userId });
    return done(`✅ Задача: <b>${esc(cmd.title)}</b>${whenText}${cmd.clientName ? `\n🏢 ${esc(cmd.clientName)}` : ""}`);
  }
  if (cmd.intent === "note" && cmd.clientId) {
    const [n] = await db.insert(note).values({ clientId: cmd.clientId, body: cmd.title.slice(0, 5000), source: "telegram", createdBy: u.userId }).returning({ id: note.id });
    await logActivity({ clientId: cmd.clientId, type: "note_added", summary: cmd.title.slice(0, 280), refType: "note", refId: n.id, actorId: u.userId });
    return done(`📝 Заметка добавлена в «${esc(cmd.clientName ?? "")}»`);
  }
  if (cmd.intent === "consultation" && cmd.clientId && cmd.date) {
    const row = await createConsultation({
      clientId: cmd.clientId, consultantId: u.userId, typeId: cmd.typeId, startAt: moscowToUtc(cmd.date, cmd.time ?? "10:00"), durationMin: cmd.durationMin,
      topic: cmd.title.length > 3 ? cmd.title[0].toUpperCase() + cmd.title.slice(1) : null,
    }, u.userId);
    return done(`🗓 Записал: <b>${esc(row.topic)}</b>${whenText}\n🏢 ${esc(cmd.clientName ?? "")} · ${formatMinutes(row.durationMin)}`);
  }
  if (cmd.intent === "consultation_done" && cmd.clientId) {
    const r = await recordHeld(u, cmd);
    if (!r) return done("Эта консультация уже отмечена или изменена — проверьте в приложении");
    const left = (r.balance ? `\nВ абонементе осталось ${formatMinutes(Math.max(0, r.balance.remaining))}` : "")
      + (r.overflow ? `\nАбонемента не хватило: ${formatMinutes(r.overflow)} пойдёт в счёт` : "")
      + (r.unpriced ? "\n⚠️ Цена не указана — в счёт не попадёт, укажите её в приложении" : "");
    return done(`✅ Консультация отмечена (${formatMinutes(r.row.durationMin)})\n🏢 ${esc(cmd.clientName ?? "")}${left}`);
  }
  return done("Не получилось выполнить команду");
}
