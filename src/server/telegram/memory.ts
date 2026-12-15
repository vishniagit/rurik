import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { InlineKeyboard, type Bot, type Context } from "grammy";
import { db } from "@/db";
import { client, note, task } from "@/db/schema";
import { redis } from "@/lib/redis";
import { getSetting } from "@/lib/settings/store";
import { parseTaskText } from "@/lib/ru-date";
import { moscowToUtc } from "@/lib/validation/crm";
import { captureTitle, clientMatches, splitMemory } from "@/lib/telegram/capture";
import { logActivity } from "@/server/activity";
import { ownerScope } from "@/server/scope";
import type { BotUser } from "./extra";

type Person = { id: string; name: string; inn: string | null };
type Entry = {
  clientId: string | null;
  name: string;
  text: string;
  group?: string;
  task: ReturnType<typeof parseTaskText> | null;
};
const key = (u: BotUser, id: string) => `ryurik:tg:capture:${u.userId}:${id}`;
const question = "Для какого клиента сохранить сообщение?";
const promptKey = (u: BotUser, chat: number, id: number) => `ryurik:tg:choose:${u.userId}:${chat}:${id}`;
async function canReadGroup(u: BotUser, group: string) {
  const tg = (await getSetting("telegram")).value;
  return u.role === "admin" && tg.intakeEnabled && tg.intakeGroupIds.includes(group);
}
const usage =
  "Напишите /remember Ромашка | Счета отправлять Анне. Или ответьте на сообщение командой /remember Ромашка.";
const label = (c: Person) => c.name + (c.inn ? ` · ИНН ${c.inn}` : "");

async function options(u: BotUser, id?: string) {
  const owner = await ownerScope({ id: u.userId, role: u.role ?? "manager" });
  return db
    .select({ id: client.id, name: client.name, inn: client.inn })
    .from(client)
    .where(
      and(isNull(client.deletedAt), id ? eq(client.id, id) : undefined, owner ? eq(client.ownerId, owner) : undefined),
    );
}

async function showMemory(ctx: Context, u: BotUser, c: Person) {
  const notes = await db
    .select({ text: note.body, at: note.createdAt, pinned: note.pinned })
    .from(note)
    .where(eq(note.clientId, c.id))
    .orderBy(desc(note.pinned), desc(note.createdAt))
    .limit(5);
  const date = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Moscow",
  });
  const lines = notes.map((n) => `${n.pinned ? "📌 " : ""}${date.format(n.at)}\n${captureTitle(n.text, 480)}`);
  const kb = new InlineKeyboard();
  if (u.role !== "observer") kb.text("＋ Задача", `ct:${c.id}`).text("＋ Запомнить", `cn:${c.id}`).row();
  kb.text("Карточка клиента", `cc:${c.id}`);
  await ctx.reply([`Память · ${label(c)}`, ...(lines.length ? lines : ["Записей пока нет."])].join("\n\n"), {
    reply_markup: kb,
    link_preview_options: { is_disabled: true },
  });
}

/** Group commands always answer the linked administrator in private. */
export async function offerCapture(
  ctx: Context,
  u: BotUser,
  kind: "task" | "note",
  name: string,
  text: string,
  group?: string,
  clientId?: string,
) {
  const to = ctx.from!.id;
  const send = (s: string) => ctx.api.sendMessage(to, s, { link_preview_options: { is_disabled: true } });
  if (u.role !== "admin" && u.role !== "manager") return void (await send("Доступен только просмотр."));
  if (!text.trim() || text.length > 5000) return void (await send("Для записи нужен текст длиной до 5000 символов."));
  const found = clientId ? await options(u, clientId) : name ? clientMatches(await options(u), name) : [];
  if ((name || clientId || kind === "note") && found.length !== 1) {
    const choices = found
      .slice(0, 5)
      .map((c) => label(c))
      .join("\n");
    if (!clientId) {
      const hint = choices
        ? `Уточните название или ИНН.\n${choices}`
        : name
          ? "Клиент не найден. Проверьте название или ИНН."
          : "Ответьте названием или ИНН.";
      const prompt = await ctx.api.sendMessage(
        to,
        `${question}\n${hint}\n\n${captureTitle(text, 220)}\n\nНа ответ есть 10 минут.`,
        {
          reply_markup: { force_reply: true, input_field_placeholder: "Название или ИНН" },
          link_preview_options: { is_disabled: true },
        },
      );
      await redis().set(promptKey(u, to, prompt.message_id), JSON.stringify({ kind, text, group }), "EX", 600);
      return;
    }
    return void (await send("Карточка недоступна. Ничего не сохранено."));
  }
  const c = found[0];
  const parsed = kind === "task" ? parseTaskText(text) : null;
  const draft: Entry = { clientId: c?.id ?? null, name: c ? label(c) : "", text, task: parsed, group };
  const id = randomUUID();
  await redis().set(key(u, id), JSON.stringify(draft), "EX", 600);
  const kb = new InlineKeyboard()
    .text(parsed ? "Записать задачу" : "Сохранить в память", `mem:yes:${id}`)
    .text("Отмена", `mem:no:${id}`);
  const preview = [
    parsed ? "Задача для меня" : "Память клиента",
    draft.name,
    parsed?.date ? `Срок · ${parsed.date.split("-").reverse().join(".")} ${parsed.time ?? ""} МСК` : "",
    captureTitle(parsed?.title || text, 2400),
    group && c ? "Запись станет доступна пользователям карточки клиента." : "",
    "Подтвердите в течение 10 минут.",
  ]
    .filter(Boolean)
    .join("\n\n");
  await ctx.api.sendMessage(to, preview, { reply_markup: kb, link_preview_options: { is_disabled: true } });
}

export function registerMemory(b: Bot, me: (ctx: Context) => BotUser) {
  b.on("message:text", async (ctx, next) => {
    const reply = ctx.message.reply_to_message;
    if (reply?.from?.id !== ctx.me.id || !reply.text?.startsWith(question) || ctx.message.text.startsWith("/"))
      return next();
    const u = me(ctx);
    const raw = await redis().getdel(promptKey(u, ctx.chat.id, reply.message_id));
    if (!raw) return void (await ctx.reply("Выбор клиента уже сделан или истёк. Повторите команду."));
    const d = JSON.parse(raw) as { kind: "task" | "note"; text: string; group?: string };
    if (d.group && !(await canReadGroup(u, d.group)))
      return void (await ctx.reply("Сбор из группы отключён или изменился доступ."));
    await offerCapture(ctx, u, d.kind, ctx.message.text.trim(), d.text, d.group);
  });
  b.command("memory", async (ctx) => {
    const u = me(ctx);
    const q = ctx.match.trim();
    if (!q) return void (await ctx.reply("Напишите /memory и название клиента или ИНН."));
    const found = clientMatches(await options(u), q);
    if (!found.length) return void (await ctx.reply("Клиент не найден. Проверьте название или ИНН."));
    if (found.length === 1) return showMemory(ctx, u, found[0]);
    const kb = new InlineKeyboard();
    for (const c of found.slice(0, 8)) kb.text(captureTitle(label(c), 60), `cm:${c.id}`).row();
    await ctx.reply("Чью память открыть?", { reply_markup: kb });
  });
  b.callbackQuery(/^cm:([a-f0-9-]{36})$/, async (ctx) => {
    const u = me(ctx);
    const [c] = await options(u, ctx.match[1]);
    await ctx.answerCallbackQuery(c ? undefined : { text: "Клиент недоступен" });
    if (c) await showMemory(ctx, u, c);
  });
  b.command("remember", async (ctx) => {
    const input = splitMemory(ctx.match);
    const reply = ctx.message?.reply_to_message;
    const body = input?.text ?? reply?.text ?? reply?.caption;
    if (!body) return void (await ctx.reply(usage));
    await offerCapture(ctx, me(ctx), "note", input?.name ?? ctx.match.trim(), body);
  });
  b.callbackQuery(/^mem:(yes|no):([a-f0-9-]{36})$/, async (ctx) => {
    const u = me(ctx);
    const raw = await redis().getdel(key(u, ctx.match[2]));
    if (!raw) return void (await ctx.answerCallbackQuery({ text: "Уже обработано или прошло 10 минут" }));
    await ctx.answerCallbackQuery().catch(() => undefined);
    const done = async (s: string, kb?: InlineKeyboard) => {
      await ctx.editMessageText(s, { reply_markup: kb }).catch(() => ctx.reply(s, { reply_markup: kb }));
    };
    if (ctx.match[1] === "no") return done("Отменено");
    const d = JSON.parse(raw) as Entry;
    if (u.role !== "admin" && u.role !== "manager") return done("Нет права записи");
    if (d.group && !(await canReadGroup(u, d.group))) return done("Сбор из группы отключён или изменился доступ.");
    const c = d.clientId ? (await options(u, d.clientId))[0] : null;
    if ((d.clientId || !d.task) && (!c || label(c) !== d.name))
      return done("Карточка клиента изменилась или недоступна. Повторите команду.");
    try {
      await db.transaction(async (tx) => {
        const common = { createdBy: u.userId, clientId: d.clientId };
        if (d.task) {
          const p = d.task;
          const [t] = await tx
            .insert(task)
            .values({
              ...common,
              title: captureTitle(p.title),
              description: d.text,
              assigneeId: u.userId,
              ackAt: new Date(),
              dueAt: p.date ? moscowToUtc(p.date, p.time ?? "23:59") : null,
              dueHasTime: !!p.time,
            })
            .returning({ id: task.id });
          if (c)
            await logActivity(
              {
                clientId: c.id,
                type: "task_created",
                summary: p.title,
                refType: "task",
                refId: t.id,
                actorId: u.userId,
              },
              tx,
            );
        } else if (c) {
          const [n] = await tx
            .insert(note)
            .values({ ...common, clientId: c.id, body: d.text, source: "telegram" })
            .returning({ id: note.id });
          await logActivity(
            { clientId: c.id, type: "note_added", summary: d.text, refType: "note", refId: n.id, actorId: u.userId },
            tx,
          );
        }
      });
    } catch {
      return done("Сохранение не подтверждено. Проверьте карточку перед повтором.");
    }
    const kb = c ? new InlineKeyboard().text("Память", `cm:${c.id}`).text("＋ Задача", `ct:${c.id}`) : undefined;
    return done(
      [d.task ? "Задача создана" : "Запись сохранена", d.name, captureTitle(d.task?.title ?? d.text, 360)]
        .filter(Boolean)
        .join("\n"),
      kb,
    );
  });
}
