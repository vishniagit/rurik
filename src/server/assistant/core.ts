import "server-only";
import { randomUUID } from "node:crypto";
import { localEnabled, localPaused, LocalError } from "./local-model";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaMessageParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import {
  activity, assistantChat, billingDoc, calendarEvent, client, contact, deal, document, mailMessage, mailThread, note, pipelineStage, task, user,
  type AssistantMessage, type AssistantProposal,
} from "@/db/schema";
import { taskVisible } from "@/server/task-visible";
import { anthropicClient } from "@/lib/integrations/anthropic";
import { createMasker, passthrough, unmaskDeep, type Masker } from "@/lib/ai/mask";
import { getSetting } from "@/lib/settings/store";
import { searchEverything } from "@/server/crm";
import { visibleAccountIds } from "@/server/mail/access";
import { todayMsk } from "@/server/billing/service";
import { ownerScope } from "@/server/scope";
import { documentFolderVisible, hiddenFolderIds } from "@/server/documents/folders";
import { clientPackages, listConsultations } from "@/server/consulting/service";

export type Me = { id: string; name: string; role: string };
export type AssistantStatus = (label: string) => void;
export class AssistantError extends Error {}

const MAX_TOOL_JSON = 12_000;
const fmtDate = (d: Date | string | null | undefined) => (d ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short", year: "numeric" }).format(new Date(d)) : null);
const fmtDateTime = (d: Date | string | null | undefined) => (d ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }).format(new Date(d)) : null);
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i, "id из результатов поиска");

function json(v: unknown) {
  const s = JSON.stringify(v);
  return s.length > MAX_TOOL_JSON ? `${s.slice(0, MAX_TOOL_JSON)}… (обрезано)` : s;
}

/** Tools bound to one user: they read only what this user may see, and never change data (changes are proposals). */
function buildTools(me: Me, accountIds: string[], status: AssistantStatus, proposals: AssistantProposal[], masker: Masker, scopeOwner: string | null) {
  const mask = masker.mask;
  const out = (v: unknown) => mask(json(v));
  // The model sees masked data, so its tool inputs may contain tokens like [ТЕЛЕФОН_1]: restore them before use.
  const tools = [
    betaZodTool({
      name: "search",
      description: "Поиск по всей базе: клиенты (название, ИНН, email), сделки, открытые задачи, документы (название и текст внутри), переписка. Начинай с него, если пользователь называет клиента, компанию или документ.",
      inputSchema: z.object({ query: z.string().min(2).describe("Что искать: название компании, фамилия, ИНН, слово из документа") }),
      run: async ({ query }) => {
        status(`Ищу «${query}»`);
        return out(await searchEverything(query, accountIds, scopeOwner, await hiddenFolderIds(me), me.id));
      },
    }),
    betaZodTool({
      name: "get_client",
      description: "Карточка клиента: реквизиты, контакты, сделки, открытые задачи, последние события ленты, заметки, счета и долг.",
      inputSchema: z.object({ clientId: uuid }),
      run: async ({ clientId }) => {
        status("Открываю карточку клиента");
        const [c] = await db.select().from(client).where(and(eq(client.id, clientId), isNull(client.deletedAt), scopeOwner ? eq(client.ownerId, scopeOwner) : undefined));
        if (!c) return "Клиент не найден";
        const [contacts, deals, tasks, events, notes, bills, owner] = await Promise.all([
          db.select({ name: contact.name, position: contact.position, phone: contact.phone, email: contact.email }).from(contact).where(eq(contact.clientId, clientId)),
          db.select({ id: deal.id, title: deal.title, amount: deal.amount, stage: pipelineStage.name, kind: pipelineStage.kind, expected: deal.expectedCloseDate })
            .from(deal).innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId)).where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt))),
          db.select({ id: task.id, title: task.title, dueAt: task.dueAt, assignee: user.name }).from(task).leftJoin(user, eq(user.id, task.assigneeId))
            .where(and(eq(task.clientId, clientId), eq(task.status, "open"), taskVisible(me.id))).orderBy(asc(task.dueAt)).limit(20),
          db.select({ type: activity.type, summary: activity.summary, at: activity.createdAt }).from(activity).where(eq(activity.clientId, clientId)).orderBy(desc(activity.createdAt)).limit(20),
          db.select({ body: note.body, at: note.createdAt }).from(note).where(eq(note.clientId, clientId)).orderBy(desc(note.pinned), desc(note.createdAt)).limit(8),
          db.select({ id: billingDoc.id, kind: billingDoc.kind, number: billingDoc.number, date: billingDoc.date, dueDate: billingDoc.dueDate, status: billingDoc.status, total: billingDoc.total, paid: billingDoc.paidTotal })
            .from(billingDoc).where(and(eq(billingDoc.clientId, clientId), isNull(billingDoc.deletedAt))).orderBy(desc(billingDoc.date)).limit(15),
          c.ownerId ? db.select({ name: user.name }).from(user).where(eq(user.id, c.ownerId)) : Promise.resolve([]),
        ]);
        return out({
          client: { id: c.id, name: c.name, legalName: c.legalName, inn: c.inn, kpp: c.kpp, status: c.status, phone: c.phone, email: c.email, address: c.address,
            director: c.director, registryStatus: c.registryStatus, tags: c.tags, source: c.source, owner: owner[0]?.name, description: c.description, link: `/clients/${c.id}` },
          contacts, deals: deals.map((d) => ({ ...d, link: `/deals/${d.id}` })),
          openTasks: tasks.map((t) => ({ ...t, dueAt: fmtDateTime(t.dueAt) })),
          timeline: events.map((e) => ({ ...e, at: fmtDate(e.at) })), notes: notes.map((n) => ({ ...n, at: fmtDate(n.at) })),
          billing: bills.map((b) => ({ ...b, link: `/billing/${b.id}` })),
        });
      },
    }),
    betaZodTool({
      name: "list_deals",
      description: "Список сделок с фильтрами. stage — часть названия этапа; status: open (в работе), won, lost.",
      inputSchema: z.object({ status: z.enum(["open", "won", "lost", "all"]).default("open"), mine: z.boolean().default(false).describe("только сделки пользователя"), stage: z.string().optional() }),
      run: async ({ status: st, mine, stage }) => {
        status("Смотрю сделки");
        const where: SQL[] = [isNull(deal.deletedAt)];
        if (st !== "all") where.push(eq(pipelineStage.kind, st));
        if (mine) where.push(eq(deal.ownerId, me.id));
        if (scopeOwner) where.push(or(eq(client.ownerId, scopeOwner), eq(deal.ownerId, scopeOwner))!);
        if (stage) where.push(ilike(pipelineStage.name, `%${stage}%`));
        const rows = await db.select({ id: deal.id, title: deal.title, amount: deal.amount, stage: pipelineStage.name, client: client.name, owner: user.name, expected: deal.expectedCloseDate, updatedAt: deal.updatedAt })
          .from(deal).innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId)).innerJoin(client, eq(client.id, deal.clientId)).leftJoin(user, eq(user.id, deal.ownerId))
          .where(and(...where)).orderBy(desc(deal.updatedAt)).limit(60);
        return out(rows.map((r) => ({ ...r, updatedAt: fmtDate(r.updatedAt), link: `/deals/${r.id}` })));
      },
    }),
    betaZodTool({
      name: "list_tasks",
      description: "Открытые задачи. when: overdue — просроченные, today — на сегодня, week — на 7 дней, all — все открытые.",
      inputSchema: z.object({ when: z.enum(["overdue", "today", "week", "all"]).default("today"), mine: z.boolean().default(true) }),
      run: async ({ when, mine }) => {
        status("Смотрю задачи");
        const where: SQL[] = [eq(task.status, "open")];
        if (mine) where.push(eq(task.assigneeId, me.id));
        where.push(taskVisible(me.id));
        if (scopeOwner) where.push(sql`(${task.assigneeId} = ${me.id} or ${task.clientId} is null or ${task.clientId} in (select id from client where owner_id = ${scopeOwner}))`);
        const endOfDay = sql`(date_trunc('day', now() at time zone 'Europe/Moscow') + interval '1 day') at time zone 'Europe/Moscow'`;
        if (when === "overdue") where.push(lt(task.dueAt, new Date()));
        if (when === "today") where.push(lt(task.dueAt, endOfDay as unknown as Date));
        if (when === "week") where.push(lt(task.dueAt, new Date(Date.now() + 7 * 86_400_000)));
        const rows = await db.select({ id: task.id, title: task.title, dueAt: task.dueAt, priority: task.priority, client: client.name, clientId: task.clientId, assignee: user.name })
          .from(task).leftJoin(client, eq(client.id, task.clientId)).leftJoin(user, eq(user.id, task.assigneeId))
          .where(and(...where)).orderBy(sql`${task.dueAt} asc nulls last`).limit(60);
        return out(rows.map((r) => ({ ...r, dueAt: fmtDateTime(r.dueAt) })));
      },
    }),
    betaZodTool({
      name: "list_invoices",
      description: "Счета и другие финансовые документы. state: unpaid — ждём оплату, overdue — просрочены, paid — оплачены. Можно ограничить клиентом.",
      inputSchema: z.object({ state: z.enum(["unpaid", "overdue", "paid", "all"]).default("unpaid"), clientId: uuid.optional(), kind: z.enum(["invoice", "quote", "act", "contract"]).default("invoice") }),
      run: async ({ state, clientId, kind }) => {
        status("Смотрю счета");
        const today = todayMsk();
        const where: SQL[] = [isNull(billingDoc.deletedAt), eq(billingDoc.kind, kind)];
        if (clientId) where.push(eq(billingDoc.clientId, clientId));
        if (scopeOwner) where.push(eq(client.ownerId, scopeOwner));
        if (state === "unpaid") where.push(inArray(billingDoc.status, ["sent", "partial", "draft"]));
        if (state === "overdue") where.push(inArray(billingDoc.status, ["sent", "partial"]), sql`${billingDoc.dueDate} < ${today}`);
        if (state === "paid") where.push(eq(billingDoc.status, "paid"));
        const rows = await db.select({ id: billingDoc.id, number: billingDoc.number, date: billingDoc.date, dueDate: billingDoc.dueDate, status: billingDoc.status, total: billingDoc.total, paid: billingDoc.paidTotal, client: client.name })
          .from(billingDoc).innerJoin(client, eq(client.id, billingDoc.clientId)).where(and(...where)).orderBy(desc(billingDoc.date)).limit(60);
        return out(rows.map((r) => ({ ...r, link: `/billing/${r.id}` })));
      },
    }),
    betaZodTool({
      name: "consultations",
      description: "Консультации и абонементы: view=upcoming — запланированные, past — прошедшие, unbilled — проведённые без счёта. С clientId — ещё и остатки абонементов клиента.",
      inputSchema: z.object({ view: z.enum(["upcoming", "past", "unbilled", "all"]).default("upcoming"), clientId: uuid.optional(), mine: z.boolean().default(false) }),
      run: async ({ view, clientId, mine }) => {
        status("Смотрю консультации");
        const rows = await listConsultations({ view, clientId, consultantId: mine ? me.id : undefined, scopeOwner }, 40);
        const visibleClient = clientId && (!scopeOwner || (await db.select({ id: client.id }).from(client).where(and(eq(client.id, clientId), eq(client.ownerId, scopeOwner)))).length);
        const packages = visibleClient ? await clientPackages(clientId!) : [];
        return out({
          consultations: rows.map((r) => ({ id: r.c.id, when: fmtDateTime(r.c.startAt), client: r.clientName, consultant: r.consultantName, topic: r.c.topic, minutes: r.c.durationMin, status: r.c.status, summary: r.c.summary?.slice(0, 600), next: r.c.nextSteps, price: r.c.price, inPackage: r.packageTitle, link: `/consultations/${r.c.id}` })),
          packages: packages.map((p) => ({ title: p.title, status: p.status, hoursLeft: Math.max(0, p.remaining) / 60, hoursTotal: p.minutesTotal / 60, validUntil: p.validUntil })),
        });
      },
    }),
    betaZodTool({
      name: "calendar",
      description: "События календаря пользователя в диапазоне дат (YYYY-MM-DD, Москва).",
      inputSchema: z.object({ from: z.string(), to: z.string() }),
      run: async ({ from, to }) => {
        status("Смотрю календарь");
        const rows = await db.select({ title: calendarEvent.title, startAt: calendarEvent.startAt, allDay: calendarEvent.allDay, location: calendarEvent.location, client: client.name })
          .from(calendarEvent).leftJoin(client, eq(client.id, calendarEvent.clientId))
          .where(and(sql`${me.id} = any(${calendarEvent.attendeeIds})`, gte(calendarEvent.startAt, new Date(`${from}T00:00:00+03:00`)), lt(calendarEvent.startAt, new Date(`${to}T23:59:59+03:00`))))
          .orderBy(asc(calendarEvent.startAt)).limit(80);
        return out(rows.map((r) => ({ ...r, startAt: fmtDateTime(r.startAt) })));
      },
    }),
    betaZodTool({
      name: "read_document",
      description: "Текст документа (договор, счёт, скан с распознанным текстом) — первые ~6000 символов.",
      inputSchema: z.object({ documentId: uuid }),
      run: async ({ documentId }) => {
        status("Читаю документ");
        const [d] = await db.select({ title: document.title, text: document.textContent, clientId: document.clientId, owner: client.ownerId }).from(document)
          .leftJoin(client, eq(client.id, document.clientId)).where(and(eq(document.id, documentId), isNull(document.deletedAt), documentFolderVisible(await hiddenFolderIds(me))));
        if (!d || (scopeOwner && d.clientId && d.owner !== scopeOwner)) return "Документ не найден";
        return mask(`«${d.title}» (/documents/${documentId})\n${(d.text ?? "(текст не распознан)").slice(0, 6000)}`);
      },
    }),
    betaZodTool({
      name: "read_email_thread",
      description: "Переписка по цепочке писем (последние 8 писем).",
      inputSchema: z.object({ threadId: uuid }),
      run: async ({ threadId }) => {
        status("Читаю переписку");
        if (!accountIds.length) return "Нет доступа к почте";
        const [t] = await db.select({ subject: mailThread.subject }).from(mailThread).where(and(eq(mailThread.id, threadId), inArray(mailThread.accountId, accountIds)));
        if (!t) return "Цепочка не найдена или недоступна";
        const msgs = await db.select({ dir: mailMessage.direction, from: mailMessage.fromName, addr: mailMessage.fromAddr, date: mailMessage.date, text: mailMessage.textBody, snippet: mailMessage.snippet })
          .from(mailMessage).where(eq(mailMessage.threadId, threadId)).orderBy(desc(mailMessage.date)).limit(8);
        return out({ subject: t.subject, link: `/mail/${threadId}`, messages: msgs.reverse().map((m) => ({ ...m, date: fmtDateTime(m.date), text: (m.text ?? m.snippet ?? "").slice(0, 1500) })) });
      },
    }),
    betaZodTool({
      name: "knowledge_base",
      description: "База знаний компании: памятки, порядок работы, готовые ответы клиентам. Ищи здесь, когда вопрос о том, как у нас принято или что отвечать.",
      inputSchema: z.object({ query: z.string().min(2) }),
      run: async ({ query }) => {
        status("Ищу в базе знаний");
        const { listArticles, relevantArticles } = await import("@/server/knowledge/queries");
        const found = await listArticles({ q: query }, 4);
        const rows = found.length ? found : await relevantArticles(query, 4);
        return out(rows.map((a) => ({ title: a.title, text: a.body.slice(0, 2500), link: `/knowledge/${a.id}` })));
      },
    }),
    betaZodTool({
      name: "propose_task",
      description: "Предложить создать задачу. Ничего не создаёт: пользователь увидит карточку и сам нажмёт «Создать».",
      inputSchema: z.object({ title: z.string().min(2), dueDate: z.string().nullable().describe("YYYY-MM-DD или null"), clientId: uuid.nullable(), dealId: uuid.nullable(), details: z.string().nullable() }),
      run: async (i) => {
        proposals.push({ id: randomUUID(), type: "task", title: i.title, dueDate: i.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(i.dueDate) ? i.dueDate : null, clientId: i.clientId, dealId: i.dealId, details: i.details, status: "pending" });
        return "Предложение показано пользователю — он подтвердит сам.";
      },
    }),
    betaZodTool({
      name: "propose_note",
      description: "Предложить добавить заметку в карточку клиента. Ничего не сохраняет без подтверждения.",
      inputSchema: z.object({ clientId: uuid, dealId: uuid.nullable(), text: z.string().min(2) }),
      run: async (i) => {
        proposals.push({ id: randomUUID(), type: "note", text: i.text, clientId: i.clientId, dealId: i.dealId, status: "pending" });
        return "Предложение показано пользователю — он подтвердит сам.";
      },
    }),
    betaZodTool({
      name: "draft_email",
      description: "Подготовить черновик письма клиенту. Пользователь откроет его в форме отправки и проверит.",
      inputSchema: z.object({ to: z.string(), subject: z.string(), body: z.string(), clientId: uuid.nullable() }),
      run: async (i) => {
        proposals.push({ id: randomUUID(), type: "email", to: i.to, subject: i.subject, body: i.body, clientId: i.clientId, status: "pending" });
        return "Черновик показан пользователю.";
      },
    }),
  ];
  for (const t of tools) {
    const run = t.run.bind(t) as (input: unknown, ctx?: unknown) => unknown;
    (t as { run: (input: unknown, ctx?: unknown) => unknown }).run = (input: unknown, ctx?: unknown) => run(unmaskDeep(input, masker), ctx);
  }
  return tools;
}

function systemPrompt(me: Me, instructions: string, masked: boolean) {
  const now = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
  return [
    `Ты — помощник в CRM «Рюрик» небольшой российской компании. Сейчас ${now} (Москва, ${todayMsk()}). Ты помогаешь сотруднику ${me.name} (${me.role === "admin" ? "администратор" : "менеджер"}).`,
    "Отвечай по-русски, коротко и по делу, с фактами из базы. Данные бери только из инструментов; если чего-то нет — так и скажи, не выдумывай.",
    "Ссылайся на записи markdown-ссылками на относительные адреса из поля link, например [ООО «Ромашка»](/clients/…). Суммы — в рублях с пробелами между разрядами.",
    "Ничего не меняй в базе сам: для задач, заметок и писем используй propose_task, propose_note, draft_email — пользователь подтвердит.",
    "Если пользователь назвал клиента — найди его через search, затем get_client. Списки делай компактными (до 10 строк).",
    masked ? "Персональные данные заменены метками вида [ТЕЛЕФОН_1] — используй метки как есть." : "",
    instructions.trim() ? `О компании (от администратора): ${instructions.trim()}` : "",
  ].filter(Boolean).join("\n");
}

/** One question to the assistant; returns the answer and proposals, and stores the turn in the chat. */
export async function askAssistant(input: { me: Me; chatId?: string | null; message: string; onStatus?: AssistantStatus }) {
  if (localPaused()) throw new AssistantError("Помощник временно отключён. В кабинете доступны команды и поиск.");
  if (localEnabled()) {
    const text=input.message.trim().slice(0,4000);
    if(!text) throw new AssistantError("Пустой вопрос");
    const chat=input.chatId ? await getChat(input.me.id,input.chatId) : null;
    if(input.chatId && !chat) throw new AssistantError("Диалог недоступен");
    const recent=chat?.messages.slice(-12) ?? [];
    const turns=recent.flatMap((m,i)=>m.role==="user" && recent[i+1]?.role==="assistant" ? [{q:m.text,a:recent[i+1].text}]:[]);
    input.onStatus?.("Уточняю план у локальной модели");
    const {discuss}=await import("./day-llm");
    const result=await discuss(input.me,text,undefined,undefined,turns).catch(e=>{
      throw new AssistantError(e instanceof LocalError?e.message:"Не удалось загрузить локальную сводку.");
    });
    const at=new Date().toISOString();
    const messages:AssistantMessage[]=[{role:"user",text,at},{role:"assistant",text:result.text,at}];
    let chatId=chat?.id;
    if(chatId) await db.update(assistantChat).set({messages:sql`${assistantChat.messages} || ${JSON.stringify(messages)}::jsonb`})
      .where(and(eq(assistantChat.id,chatId),eq(assistantChat.userId,input.me.id)));
    else {
      const [created]=await db.insert(assistantChat).values({userId:input.me.id,title:text.slice(0,80),messages}).returning({id:assistantChat.id});
      chatId=created.id;
    }
    return {chatId,answer:result.text,proposals:[] as AssistantProposal[],tools:[result.model]};
  }
  const ai = await getSetting("ai");
  if (!ai.secret.apiKey || !ai.value.enabled) throw new AssistantError("AI не подключён: добавьте ключ Claude в Настройки → Ключи и домен");
  if (!ai.value.assistantEnabled) throw new AssistantError("Помощник выключен администратором (Настройки → AI)");
  const text = input.message.trim().slice(0, 4000);
  if (!text) throw new AssistantError("Пустой вопрос");

  let chat = input.chatId ? (await db.select().from(assistantChat).where(and(eq(assistantChat.id, input.chatId), eq(assistantChat.userId, input.me.id))))[0] : undefined;
  if (!chat) [chat] = await db.insert(assistantChat).values({ userId: input.me.id, title: text.slice(0, 80) }).returning();

  const masker = ai.value.maskPii ? createMasker() : passthrough;
  const proposals: AssistantProposal[] = [];
  const toolsUsed: string[] = [];
  const status: AssistantStatus = (label) => { toolsUsed.push(label); input.onStatus?.(label); };
  const accountIds = await visibleAccountIds(input.me);
  const history: BetaMessageParam[] = chat.messages.slice(-12).map((m) => ({ role: m.role, content: masker.mask(m.text) }));
  history.push({ role: "user", content: masker.mask(text) });

  const runner = anthropicClient(ai.secret.apiKey, ai.value.proxyUrl).beta.messages.toolRunner({
    model: ai.value.model,
    max_tokens: 8000,
    max_iterations: 8,
    thread: false,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: "medium" },
    system: systemPrompt(input.me, ai.value.instructions, ai.value.maskPii),
    messages: history,
    tools: buildTools(input.me, accountIds, status, proposals, masker, await ownerScope(input.me)),
  });
  const final = await runner.runUntilDone();
  if (final.stop_reason === "refusal") throw new AssistantError("Модель отказалась отвечать на этот вопрос");
  let answer = masker.unmask(final.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim());
  if (!answer) answer = proposals.length ? "Подготовил предложения — проверьте и подтвердите." : "Не получилось сформулировать ответ. Попробуйте спросить иначе.";
  const unmasked = proposals.map((p) => JSON.parse(masker.unmask(JSON.stringify(p))) as AssistantProposal);

  const now = new Date().toISOString();
  const turn: AssistantMessage[] = [
    { role: "user", text, at: now },
    { role: "assistant", text: answer, at: new Date().toISOString(), proposals: unmasked.length ? unmasked : undefined, tools: toolsUsed.length ? toolsUsed : undefined },
  ];
  const usage = final.usage;
  // Append in SQL: two quick questions in one chat never overwrite each other.
  await db.update(assistantChat).set({
    messages: sql`${assistantChat.messages} || ${JSON.stringify(turn)}::jsonb`,
    tokens: sql`jsonb_build_object('input', coalesce((${assistantChat.tokens}->>'input')::int, 0) + ${usage?.input_tokens ?? 0}, 'output', coalesce((${assistantChat.tokens}->>'output')::int, 0) + ${usage?.output_tokens ?? 0})`,
  }).where(eq(assistantChat.id, chat.id));
  return { chatId: chat.id, answer, proposals: unmasked, tools: toolsUsed };
}

export async function listChats(userId: string) {
  return db.select({ id: assistantChat.id, title: assistantChat.title, updatedAt: assistantChat.updatedAt }).from(assistantChat)
    .where(eq(assistantChat.userId, userId)).orderBy(desc(assistantChat.updatedAt)).limit(30);
}

export async function getChat(userId: string, id: string) {
  const [c] = await db.select().from(assistantChat).where(and(eq(assistantChat.id, id), eq(assistantChat.userId, userId)));
  return c ?? null;
}

