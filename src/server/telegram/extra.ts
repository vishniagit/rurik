import { and, asc, desc, eq, gte, ilike, isNull, lt, or, sql } from "drizzle-orm";
import { InlineKeyboard, type Bot, type Context } from "grammy";
import { db } from "@/db";
import { activity, billingDoc, calendarEvent, client, contact, deal, note, pipelineStage, task, user } from "@/db/schema";
import { taskVisible } from "@/server/task-visible";
import { escHtml as esc } from "@/lib/html";
import { redis } from "@/lib/redis";
import { moscowToUtc } from "@/lib/validation/crm";
import { logActivity } from "@/server/activity";
import { receivables } from "@/server/billing/queries";
import { appLink } from "@/server/notify";
import { ownerScope } from "@/server/scope";
import { createTaskFromText, postponeTask, setTaskDone } from "@/server/tasks";

export type BotUser = { userId: string; name: string; role: string | null };
type Me = (ctx: Context) => BotUser;

const READ_ONLY = "У вас роль «Наблюдатель» — только просмотр.";
const linkOk = () => /^https:\/\//.test(process.env.APP_URL ?? "");
const open = (path: string, label = "Открыть в Рюрике") => (linkOk() ? `\n<a href="${appLink(path)}">${label}</a>` : "");
const money = (n: number) => `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }).format(n)} ₽`;
const day = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "short", day: "numeric", month: "short" }).format(d);
const hm = (d: Date) => new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(d);
const mskDate = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(d);
const html = { parse_mode: "HTML" as const, link_preview_options: { is_disabled: true } };
const UUID = /^[0-9a-f-]{36}$/;
const pendingKey = (chatId: number) => `ryurik:tg:pending:${chatId}`;

export async function voiceCaptureTarget(chatId: number, promptId: number, userId: string) {
  const raw = await redis().get(pendingKey(chatId));
  if (!raw) return null;
  const p = JSON.parse(raw) as { userId: string; kind: string; clientId: string; promptId: number };
  if (p.promptId !== promptId || p.userId !== userId || (p.kind !== "task" && p.kind !== "note")) return null;
  return { kind: p.kind as "task" | "note", clientId: p.clientId };
}

async function scopeOf(u: BotUser) {
  return ownerScope({ id: u.userId, role: u.role ?? "manager" });
}

async function clientInBotScope(u: BotUser, clientId: string) {
  const owner = await scopeOf(u);
  const [c] = await db.select().from(client).where(and(eq(client.id, clientId), isNull(client.deletedAt), owner ? eq(client.ownerId, owner) : undefined));
  return c ?? null;
}

export async function clientSummary(u: BotUser, clientId: string) {
  const c = await clientInBotScope(u, clientId);
  if (!c) return null;
  const today = mskDate(new Date());
  const [contacts, deals, tasks, debt, events] = await Promise.all([
    db.select({ name: contact.name, phone: contact.phone, email: contact.email }).from(contact).where(eq(contact.clientId, clientId)).orderBy(desc(contact.isPrimary)).limit(3),
    db.select({ title: deal.title, amount: deal.amount, stage: pipelineStage.name }).from(deal).innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId))
      .where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt), eq(pipelineStage.kind, "open"))).limit(5),
    db.select({ title: task.title, dueAt: task.dueAt }).from(task).where(and(eq(task.clientId, clientId), eq(task.status, "open"), taskVisible(u.userId))).orderBy(sql`${task.dueAt} asc nulls last`).limit(5),
    db.select({ sum: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}), 0)`, overdue: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}) filter (where ${billingDoc.dueDate} < ${today}), 0)` })
      .from(billingDoc).where(and(eq(billingDoc.clientId, clientId), eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), sql`${billingDoc.status} in ('sent','partial')`)),
    db.select({ summary: activity.summary, at: activity.createdAt }).from(activity).where(eq(activity.clientId, clientId)).orderBy(desc(activity.createdAt)).limit(3),
  ]);
  const lines = [`<b>${esc(c.name)}</b>${c.inn ? ` · ИНН ${c.inn}` : ""}`];
  if (c.phone) lines.push(`📞 ${esc(c.phone)}`);
  if (c.email) lines.push(`✉️ ${esc(c.email)}`);
  for (const p of contacts) lines.push(`👤 ${esc([p.name, p.phone, p.email].filter(Boolean).join(", "))}`);
  if (deals.length) lines.push("\n<b>Сделки в работе</b>", ...deals.map((d) => `• ${esc(d.title)} — ${esc(d.stage)}${d.amount ? `, ${money(Number(d.amount))}` : ""}`));
  if (tasks.length) lines.push("\n<b>Задачи</b>", ...tasks.map((t) => `• ${esc(t.title)}${t.dueAt ? ` (${day(t.dueAt)})` : ""}`));
  const sum = Number(debt[0]?.sum ?? 0), overdue = Number(debt[0]?.overdue ?? 0);
  if (sum > 0) lines.push(`\n💰 Долг: <b>${money(sum)}</b>${overdue > 0 ? `, просрочено ${money(overdue)}` : ""}`);
  if (events.length) lines.push("\n<b>Последнее</b>", ...events.map((e) => `• ${day(e.at)}: ${esc(e.summary.slice(0, 80))}`));
  return { text: lines.join("\n") + open(`/clients/${c.id}`, "Открыть карточку"), keyboard: new InlineKeyboard().text("➕ Задача", `ct:${c.id}`).text("📝 Заметка", `cn:${c.id}`).row().text("📖 Память", `cm:${c.id}`) };
}

export async function debtsText(u: BotUser) {
  const rows = await receivables(await scopeOf(u));
  if (!rows.length) return "Неоплаченных выставленных счетов нет 🎉";
  const total = rows.reduce((s, r) => s + r.debt, 0);
  const overdue = rows.reduce((s, r) => s + r.overdue, 0);
  return [
    `<b>Нам должны ${money(total)}</b>${overdue ? `, из них просрочено ${money(overdue)}` : ""}`,
    ...rows.slice(0, 15).map((r) => `• ${esc(r.clientName)} — ${money(r.debt)}${r.overdue ? ` ⚠️ ${money(r.overdue)}` : ""}`),
    rows.length > 15 ? `…и ещё ${rows.length - 15}` : "",
  ].filter(Boolean).join("\n") + open("/billing/debts");
}

export async function weekText(userId: string) {
  const today = mskDate(new Date());
  const startOfToday = new Date(`${today}T00:00:00+03:00`);
  const until = new Date(startOfToday.getTime() + 8 * 86_400_000);
  const mine = and(eq(task.assigneeId, userId), eq(task.status, "open"));
  const [overdue, tasks, events] = await Promise.all([
    db.select({ title: task.title, at: task.dueAt, total: sql<number>`count(*) over()::int` }).from(task).where(and(mine, lt(task.dueAt, startOfToday))).orderBy(desc(task.dueAt)).limit(7),
    db.select({ title: task.title, at: task.dueAt, timed: task.dueHasTime, clientName: client.name }).from(task).leftJoin(client, eq(client.id, task.clientId))
      .where(and(mine, gte(task.dueAt, startOfToday), lt(task.dueAt, until))).orderBy(asc(task.dueAt)).limit(40),
    db.select({ title: calendarEvent.title, at: calendarEvent.startAt, allDay: calendarEvent.allDay, clientName: client.name }).from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId))
      .where(and(sql`${userId} = any(${calendarEvent.attendeeIds})`, gte(calendarEvent.endAt, new Date()), lt(calendarEvent.startAt, until))).orderBy(asc(calendarEvent.startAt)).limit(30),
  ]);
  const cut = (s: string) => esc(s.length > 80 ? `${s.slice(0, 79)}…` : s);
  const items = [
    // An event that began earlier and is still going belongs to today.
    ...events.map((e) => ({ at: e.at < startOfToday ? startOfToday : e.at, line: `📅 ${e.allDay || e.at < startOfToday ? "" : `${hm(e.at)} `}${cut(e.title)}${e.clientName ? ` (${cut(e.clientName)})` : ""}` })),
    ...tasks.map((t) => ({ at: t.at!, line: `✔️ ${t.timed ? `${hm(t.at!)} ` : ""}${cut(t.title)}${t.clientName ? ` (${cut(t.clientName)})` : ""}` })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  const blocks: string[] = [];
  if (overdue.length) {
    const more = (overdue[0].total ?? overdue.length) - overdue.length;
    blocks.push(`<b>⚠️ Просрочено</b>\n${overdue.map((t) => `✔️ ${cut(t.title)}`).join("\n")}${more > 0 ? `\n…и ещё ${more}` : ""}`);
  }
  const groups = new Map<string, string[]>();
  for (const i of items) groups.set(day(i.at), [...(groups.get(day(i.at)) ?? []), i.line]);
  for (const [k, v] of groups) blocks.push(`<b>${k}</b>\n${v.join("\n")}`);
  if (!blocks.length) return "На неделю ничего не запланировано";
  // Telegram allows 4096 characters: keep whole blocks.
  let out = "";
  for (const b of blocks) {
    if (out.length + b.length > 3800) return `${out}\n\n…остальное — в Рюрике`;
    out += `${out ? "\n\n" : ""}${b}`;
  }
  return out;
}

function taskReply(r: Awaited<ReturnType<typeof createTaskFromText>>) {
  const when = r.parsed.date ? `\n🗓 ${r.parsed.date.split("-").reverse().join(".")}${r.parsed.time ? ` в ${r.parsed.time}` : ""}` : "\nбез срока";
  return {
    text: `✅ Задача: <b>${esc(r.task.title)}</b>${when}${r.clientName ? `\n🏢 ${esc(r.clientName)}` : ""}`,
    keyboard: new InlineKeyboard().text("✅ Выполнено", `td:${r.task.id}`).text("📅 Завтра", `tt:${r.task.id}`).text("🗑 Удалить", `tx:${r.task.id}`),
  };
}

/** Task, client and money commands of the team bot. Register before the generic callback and message handlers. */
export function registerExtra(b: Bot, me: Me) {
  b.command("task", async (ctx) => {
    const u = me(ctx);
    if (u.role === "observer") return void ctx.reply(READ_ONLY);
    const text = ctx.match?.trim();
    if (!text) return void ctx.reply("Напишите задачу после команды, например:\n/task позвонить Ромашке завтра в 15:00");
    const r = taskReply(await createTaskFromText(u.userId, text, { scopeOwner: await scopeOf(u) }));
    await ctx.reply(r.text, { ...html, reply_markup: r.keyboard });
  });

  b.command(["client", "find"], async (ctx) => {
    const u = me(ctx);
    const q = ctx.match?.trim();
    if (!q) return void ctx.reply("Напишите так: /client Ромашка (название, ИНН или телефон)");
    const owner = await scopeOf(u);
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const digits = q.replace(/\D/g, "");
    // Phones are compared by their last 10 digits («8 999…» = «+7 999…»), contacts included.
    const tail = digits.length >= 10 ? digits.slice(-10) : digits;
    const onlyDigits = (col: unknown) => sql`regexp_replace(coalesce(${col}, ''), '\\D', '', 'g') like ${`%${tail}%`}`;
    const rows = await db.select({ id: client.id, name: client.name }).from(client)
      .where(and(isNull(client.deletedAt), owner ? eq(client.ownerId, owner) : undefined,
        or(ilike(client.name, like), ilike(client.legalName, like),
          digits.length >= 4 ? onlyDigits(client.phone) : undefined,
          digits.length >= 4 ? sql`coalesce(${client.inn}, '') like ${`%${digits}%`}` : undefined,
          digits.length >= 4 ? sql`exists (select 1 from contact ct where ct.client_id = ${client.id} and regexp_replace(coalesce(ct.phone, ''), '\\D', '', 'g') like ${`%${tail}%`})` : undefined)))
      .orderBy(asc(client.name)).limit(8);
    if (!rows.length) return void ctx.reply("Не нашёл таких клиентов.");
    if (rows.length === 1) {
      const s = await clientSummary(u, rows[0].id);
      if (s) return void ctx.reply(s.text, { ...html, reply_markup: s.keyboard });
    }
    const kb = new InlineKeyboard();
    for (const r of rows) kb.text(r.name.slice(0, 60), `cc:${r.id}`).row();
    await ctx.reply("Кого показать?", { reply_markup: kb });
  });

  b.command("debts", async (ctx) => ctx.reply(await debtsText(me(ctx)), html));
  b.command("week", async (ctx) => ctx.reply(await weekText(me(ctx).userId), html));
  b.command("chats", async (ctx) => {
    const { listChats } = await import("@/server/clientbot/queries");
    const u = me(ctx);
    const rows = (await listChats({ box: "open", meId: u.userId, scopeOwner: await scopeOf(u) })).filter((c) => c.unread > 0);
    if (!rows.length) return void ctx.reply("Непрочитанных сообщений от клиентов нет.");
    await ctx.reply(rows.slice(0, 10).map((c) => `💬 <b>${esc(c.clientName ?? c.name)}</b> (${c.unread}): ${esc((c.lastText ?? "").slice(0, 120))}${open(`/chats/${c.id}`, "ответить")}`).join("\n\n"), html);
  });

  b.callbackQuery(/^cc:/, async (ctx) => {
    const id = ctx.callbackQuery.data.slice(3);
    const s = UUID.test(id) ? await clientSummary(me(ctx), id) : null;
    await ctx.answerCallbackQuery(s ? undefined : { text: "Клиент недоступен" });
    if (s) await ctx.reply(s.text, { ...html, reply_markup: s.keyboard });
  });

  b.callbackQuery(/^c[tn]:/, async (ctx) => {
    const u = me(ctx);
    if (u.role === "observer") return void ctx.answerCallbackQuery({ text: READ_ONLY });
    const [cmd, id] = ctx.callbackQuery.data.split(":");
    const c = UUID.test(id) ? await clientInBotScope(u, id) : null;
    if (!c) return void ctx.answerCallbackQuery({ text: "Клиент недоступен" });
    await ctx.answerCallbackQuery();
    const prompt = await ctx.reply(cmd === "ct" ? `Какую задачу поставить по «${c.name}»? Можно со сроком: «отправить КП в пятницу».` : `Напишите заметку для «${c.name}» или ответьте голосом.`, { reply_markup: { force_reply: true, input_field_placeholder: cmd === "ct" ? "Задача" : "Заметка" } });
    await redis().set(pendingKey(ctx.chat!.id), JSON.stringify({ userId: u.userId, kind: cmd === "ct" ? "task" : "note", clientId: c.id, promptId: prompt.message_id }), "EX", 600);
  });

  b.callbackQuery(/^t[dhtxak]:/, async (ctx) => {
    const u = me(ctx);
    if (u.role === "observer") return void ctx.answerCallbackQuery({ text: READ_ONLY });
    const [cmd, id] = ctx.callbackQuery.data.split(":");
    const [t] = UUID.test(id) ? await db.select().from(task).where(eq(task.id, id)) : [];
    // Only the person responsible (or who set it, or an admin) may change a task from Telegram.
    if (!t || (t.isPrivate && t.assigneeId !== u.userId) || (t.assigneeId !== u.userId && t.createdBy !== u.userId && t.reviewBy !== u.userId && u.role !== "admin")) return void ctx.answerCallbackQuery({ text: "Задача недоступна" });
    const actor = { id: u.userId, name: u.name, role: u.role };
    const flow = await import("@/server/task-flow");
    let result: string;
    if (cmd === "ta") {
      const r = await flow.ackTask(t.id, actor);
      await ctx.answerCallbackQuery({ text: r.ok ? "👍 Принято в работу" : r.error ?? "Не получилось" });
      if (r.ok) await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [[{ text: "✅ Выполнено", callback_data: `td:${t.id}` }]] } }).catch(() => undefined);
      return;
    }
    if (cmd === "tk") {
      const r = await flow.acceptTask(t.id, actor);
      await ctx.answerCallbackQuery({ text: r.ok ? "👍 Принято" : r.error ?? "Не получилось" });
      if (r.ok) await ctx.editMessageText(`👍 Принято: ${esc(t.title)}`, html).catch(() => undefined);
      return;
    }
    if (cmd === "td" && flow.needsResult(t, u.userId)) {
      // A delegated task is finished with a result: asked here, answered as a reply.
      await ctx.answerCallbackQuery();
      const reviewer = t.reviewBy ? (await db.select({ name: user.name }).from(user).where(eq(user.id, t.reviewBy)))[0]?.name : null;
      const prompt = await ctx.reply(`Что сделано по задаче «${t.title}»? Ответьте на это сообщение — итог уйдёт на проверку${reviewer ? `: ${reviewer}` : ""}.`, { reply_markup: { force_reply: true, input_field_placeholder: "Итог" } });
      await redis().set(pendingKey(ctx.chat!.id), JSON.stringify({ kind: "result", taskId: t.id, promptId: prompt.message_id }), "EX", 1800);
      return;
    }
    if (cmd === "td") {
      if (t.status === "review" && flow.canReviewTask(t, actor)) result = (await flow.acceptTask(t.id, actor)).ok ? "👍 Принято" : "Уже принято";
      else result = t.status === "review" ? "Уже на проверке" : (await setTaskDone(t.id, true, u.userId)) ? "✅ Выполнено" : "Уже выполнена";
    } else if (cmd === "tx") {
      if (t.createdBy !== u.userId && u.role !== "admin") return void ctx.answerCallbackQuery({ text: "Удалить может только автор" });
      await db.delete(task).where(eq(task.id, t.id));
      result = "🗑 Удалена";
    } else {
      const base = t.dueAt && t.dueAt.getTime() > Date.now() ? t.dueAt : new Date();
      const next = cmd === "th" ? new Date(base.getTime() + 3_600_000) : moscowToUtc(mskDate(new Date(Date.now() + 86_400_000)), t.dueHasTime && t.dueAt ? hm(t.dueAt) : "23:59");
      const withTime = cmd === "th" ? true : t.dueHasTime;
      const plan = flow.planDueChange(t, next, actor);
      if (!plan.ok && plan.needReason) {
        // The assignee of a delegated task says why — as a reply.
        await ctx.answerCallbackQuery();
        const prompt = await ctx.reply(`Почему переносите «${t.title}»? Ответьте на это сообщение — причина уйдёт тому, кто поручил.`, { reply_markup: { force_reply: true, input_field_placeholder: "Причина переноса" } });
        await redis().set(pendingKey(ctx.chat!.id), JSON.stringify({ kind: "reason", taskId: t.id, to: next.toISOString(), withTime, label: cmd === "th" ? `на ${hm(next)}` : "на завтра", promptId: prompt.message_id }), "EX", 1800);
        return;
      }
      if (!plan.ok) return void ctx.answerCallbackQuery({ text: plan.error });
      const moved = await postponeTask(t.id, next, withTime, plan.patch);
      if (!moved) return void ctx.answerCallbackQuery({ text: "Задача уже выполнена" });
      await flow.announcePostpone(t, plan.postponed, actor, withTime);
      result = cmd === "th" ? `⏰ Перенесено на ${hm(next)}` : `📅 Перенесено на завтра`;
    }
    await ctx.answerCallbackQuery({ text: result });
    await ctx.editMessageText(`${result}: ${esc(t.title)}`, html).catch(() => undefined);
  });

  // Answer to «Какую задачу поставить…» / «Напишите заметку…».
  b.on("message:text", async (ctx, next) => {
    if (ctx.message.text.startsWith("/")) return next();
    const raw = await redis().get(pendingKey(ctx.chat.id)).catch(() => null);
    if (!raw) return next();
    const p = JSON.parse(raw) as
      | { kind: "task" | "note"; userId: string; clientId: string; promptId: number }
      | { kind: "result"; taskId: string; promptId: number }
      | { kind: "reason"; taskId: string; to: string; withTime: boolean; label: string; promptId: number };
    // Only a reply to that very question counts — anything else (a forward, «? вопрос») goes its usual way.
    if (ctx.message.reply_to_message?.message_id !== p.promptId) return next();
    if ("clientId" in p && p.userId !== me(ctx).userId) return next();
    await redis().del(pendingKey(ctx.chat.id)).catch(() => undefined);
    const u = me(ctx);
    if (p.kind === "result" || p.kind === "reason") {
      const actor = { id: u.userId, name: u.name, role: u.role };
      const flow = await import("@/server/task-flow");
      if (p.kind === "result") {
        const r = await flow.submitTask(p.taskId, actor, ctx.message.text);
        return void ctx.reply(r.ok ? `✅ ${r.message}` : `${r.error}. Нажмите «Выполнено» ещё раз.`);
      }
      const [t] = await db.select().from(task).where(eq(task.id, p.taskId));
      if (!t || t.status !== "open" || t.assigneeId !== u.userId) return void ctx.reply("Задача уже закрыта или не ваша.");
      const plan = flow.planDueChange(t, new Date(p.to), actor, ctx.message.text);
      if (!plan.ok) return void ctx.reply(`${plan.error}. Нажмите кнопку переноса ещё раз.`);
      await postponeTask(t.id, new Date(p.to), p.withTime, plan.patch);
      await flow.announcePostpone(t, plan.postponed, actor, p.withTime);
      return void ctx.reply(`📅 Перенесено ${p.label}: ${t.title}`);
    }
    const c = await clientInBotScope(u, p.clientId);
    if (!c || u.role === "observer") return void ctx.reply("Клиент недоступен.");
    if (p.kind === "task") {
      const r = taskReply(await createTaskFromText(u.userId, ctx.message.text, { clientId: c.id }));
      return void ctx.reply(r.text, { ...html, reply_markup: r.keyboard });
    }
    const [n] = await db.insert(note).values({ clientId: c.id, body: ctx.message.text.slice(0, 5000), source: "telegram", createdBy: u.userId }).returning({ id: note.id });
    await logActivity({ clientId: c.id, type: "note_added", summary: ctx.message.text.slice(0, 280), refType: "note", refId: n.id, actorId: u.userId });
    await ctx.reply(`📝 Заметка добавлена в «${c.name}».`);
  });
}

export const EXTRA_COMMANDS = [
  { command: "task", description: "Поставить задачу: /task позвонить завтра в 15:00" },
  { command: "remember", description: "Запомнить: /remember Ромашка | Условия оплаты" },
  { command: "memory", description: "Память клиента: /memory Ромашка" },
  { command: "client", description: "Карточка клиента: /client Ромашка" },
  { command: "week", description: "План на 7 дней" },
  { command: "debts", description: "Кто сколько должен" },
  { command: "chats", description: "Непрочитанные сообщения клиентов" },
];

/** Extra lines for the morning digest: money, contracts and waiting customers. */
export async function digestExtras(userId: string, role: string) {
  const today = mskDate(new Date());
  const out: string[] = [];
  const [inv] = await db.select({ n: sql<number>`count(*)::int`, sum: sql<string>`coalesce(sum(${billingDoc.total} - ${billingDoc.paidTotal}), 0)` })
    .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId))
    .where(and(eq(billingDoc.kind, "invoice"), isNull(billingDoc.deletedAt), sql`${billingDoc.status} in ('sent','partial')`, sql`${billingDoc.dueDate} < ${today}`, eq(client.ownerId, userId)));
  if (inv?.n) out.push(`💸 Просроченных счетов у ваших клиентов: ${inv.n} на ${money(Number(inv.sum))}`);
  const contracts = await db.execute<{ n: number }>(sql`select count(*)::int as n from document d left join client c on c.id = d.client_id
    where d.deleted_at is null and d.contract_end between ${today}::date and ${today}::date + 7 and coalesce(c.owner_id, d.created_by) = ${userId}`);
  const n = (contracts as unknown as { n: number }[])[0]?.n ?? 0;
  if (n) out.push(`📄 Договоров заканчивается на этой неделе: ${n}`);
  const { unreadChats } = await import("@/server/clientbot/queries");
  const chats = await unreadChats(await ownerScope({ id: userId, role }));
  if (chats) out.push(`💬 Клиенты ждут ответа в чатах: ${chats}`);
  return out.join("\n");
}
