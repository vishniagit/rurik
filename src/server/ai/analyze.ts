import { readFile } from "node:fs/promises";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaContentBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { aiFeedback, client, contact, document, documentVersion, inboxItem } from "@/db/schema";
import { aiSuggestionSchema, type AiSuggestion } from "@/lib/ai/schema";
import { getSetting } from "@/lib/settings/store";
import { anthropicClient } from "@/lib/integrations/anthropic";
import { createMasker, passthrough, unmaskDeep, type Masker } from "@/lib/ai/mask";
import { isTelegramGroupItem } from "@/lib/telegram/group-intake";
import { storagePath } from "@/server/documents/storage";
import { applySuggestion } from "@/server/inbox/apply";
import { afterAnalysis } from "@/server/inbox/notify";

const MAX_BODY = 20_000;
const MAX_DOC_TEXT = 8_000;

function today() {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date());
}

async function clientDirectory() {
  const rows = await db
    .select({ id: client.id, name: client.name, inn: client.inn, email: client.email, domains: client.emailDomains, phone: client.phone })
    .from(client)
    .where(isNull(client.deletedAt))
    .limit(600);
  const contacts = await db.select({ clientId: contact.clientId, name: contact.name, email: contact.email, phone: contact.phone }).from(contact).limit(2000);
  return rows.map((r) => ({
    id: r.id, name: r.name, inn: r.inn ?? undefined, email: r.email ?? undefined, phone: r.phone ?? undefined,
    domains: r.domains.length ? r.domains : undefined,
    contacts: contacts.filter((c) => c.clientId === r.id).map((c) => [c.name, c.email, c.phone].filter(Boolean).join(" ")).slice(0, 5),
  }));
}

export function buildSystemPrompt(instructions: string) {
  return [
    "Ты — помощник менеджера в CRM «Рюрик» небольшой российской компании. Ты разбираешь входящее: письма, сообщения сотрудников из Telegram, файлы.",
    "Задача: понять суть, определить клиента и предложить конкретные действия в CRM. Пиши по-русски, кратко и по делу.",
    "Правила:",
    "- clientId выбирай только из переданного списка клиентов. Совпадение по ИНН, email, домену почты или имени контакта надёжнее названия.",
    "- Если сообщение явно от нового контрагента — match=new и заполни известные поля (название, ИНН, email, телефон). Не выдумывай реквизиты.",
    "- Сообщения сотрудника из Telegram обычно описывают разговор с клиентом: клиент упоминается по названию или имени.",
    "- Даты указывай в часовом поясе Москвы. «Завтра», «в пятницу» и т. п. переводи в конкретную дату относительно текущей.",
    "- Задача — то, что должен сделать наш сотрудник. Событие — встреча/звонок с конкретным временем. Сделка — только если речь о новой продаже с предметом.",
    "- Рассылки, уведомления сервисов и спам: category=spam или info, match=none, без действий.",
    instructions.trim() ? `Контекст компании от администратора:\n${instructions.trim()}` : "",
  ].filter(Boolean).join("\n");
}

async function attachmentBlocks(documentIds: string[], m: Masker = passthrough, textOnly = false) {
  if (!documentIds.length) return [] as BetaContentBlockParam[];
  const docs = await db
    .select({ d: document, v: documentVersion })
    .from(document)
    .innerJoin(documentVersion, and(eq(documentVersion.documentId, document.id), eq(documentVersion.version, document.version)))
    .where(inArray(document.id, documentIds));
  const blocks: BetaContentBlockParam[] = [];
  for (const { d, v } of docs.slice(0, 6)) {
    if (d.textContent?.trim()) {
      blocks.push({ type: "text", text: m.mask(`Вложение «${v.filename}» (текст):\n${d.textContent.slice(0, MAX_DOC_TEXT)}`) });
    } else if (textOnly) {
      // Masking is on: scans can't be masked, so only their recognized text is sent.
      blocks.push({ type: "text", text: `Вложение «${v.filename}» (${v.mime}, без распознанного текста — не отправлено из-за маскирования данных)` });
    } else if (/^image\/(png|jpeg|webp|gif)$/.test(v.mime) && v.size < 4_500_000) {
      const data = (await readFile(storagePath(v.storageKey))).toString("base64");
      blocks.push({ type: "text", text: `Вложение «${v.filename}» (изображение):` });
      blocks.push({ type: "image", source: { type: "base64", media_type: v.mime as "image/png", data } });
    } else if (v.mime === "application/pdf" && v.size < 8_000_000) {
      const data = (await readFile(storagePath(v.storageKey))).toString("base64");
      blocks.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data }, title: v.filename });
    } else {
      blocks.push({ type: "text", text: `Вложение «${v.filename}» (${v.mime}, текст недоступен)` });
    }
  }
  return blocks;
}

export async function analyzeInboxItem(itemId: string) {
  const [item] = await db.select().from(inboxItem).where(eq(inboxItem.id, itemId));
  if (!item) return { skipped: "missing" };
  if (item.status === "done" || item.status === "dismissed") return { skipped: "already processed" };
  // An older request may finish after a Telegram edit or a manual decision.
  const current = and(eq(inboxItem.id, itemId), eq(inboxItem.body, item.body),
    inArray(inboxItem.status, ["new", "analyzing", "suggested", "error"]));
  const ai = await getSetting("ai");
  if (!ai.value.enabled || !ai.secret.apiKey) {
    await db.update(inboxItem).set({ status: "new", aiError: ai.value.enabled && !ai.secret.apiKey ? "AI включён, но нет ключа: Настройки → Ключи и домен" : null }).where(current);
    return { skipped: "ai disabled" };
  }
  const [started] = await db.update(inboxItem).set({ status: "analyzing", aiError: null }).where(current).returning({ id: inboxItem.id });
  if (!started) return { skipped: "processed or edited before analysis" };

  const masker = ai.value.maskPii ? createMasker() : passthrough;
  const [directory, feedback, attachments] = await Promise.all([
    clientDirectory(),
    db.select({ s: aiFeedback.summary }).from(aiFeedback).orderBy(desc(aiFeedback.createdAt)).limit(8),
    attachmentBlocks(item.documentIds, masker, ai.value.maskPii),
  ]);
  const fromGroup = isTelegramGroupItem(item);
  const sourceLabel = {
    email: "Письмо", telegram: fromGroup ? "Сообщение из группы Telegram" : "Сообщение сотрудника в Telegram-бот",
    manual: "Заметка, добавленная вручную", document: "Загруженный документ",
  }[item.source];
  const content: BetaContentBlockParam[] = [
    { type: "text", text: `Сейчас: ${today()} (Москва).\n\nСписок клиентов (JSON):\n${masker.mask(JSON.stringify(directory))}` },
    ...(feedback.length ? [{ type: "text" as const, text: `Как пользователи исправляли прошлые разборы (учитывай):\n${feedback.map((f) => `- ${f.s}`).join("\n")}` }] : []),
    { type: "text", text: masker.mask(`${sourceLabel}.\nОт: ${item.fromLabel ?? "—"}\nТема: ${item.title}\n\n${item.body.slice(0, MAX_BODY)}`) },
    ...attachments,
  ];

  try {
    const res = await anthropicClient(ai.secret.apiKey, ai.value.proxyUrl).beta.messages.parse({
      model: ai.value.model,
      max_tokens: 8000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: buildSystemPrompt(ai.value.instructions) + (ai.value.maskPii ? "\nПерсональные данные заменены метками вида [ТЕЛЕФОН_1] — используй их как есть, не выдумывай настоящие значения." : ""),
      messages: [{ role: "user", content }],
      output_config: { effort: "medium", format: betaZodOutputFormat(aiSuggestionSchema) },
    });
    if (res.stop_reason === "refusal" || !res.parsed_output) {
      throw new Error(res.stop_reason === "refusal" ? "Модель отказалась разбирать это сообщение" : "Не удалось разобрать ответ модели");
    }
    const suggestion = sanitize(unmaskDeep(res.parsed_output, masker), directory.map((d) => d.id));
    const tokens = (res.usage.input_tokens ?? 0) + (res.usage.output_tokens ?? 0);
    const [saved] = await db.update(inboxItem).set({
      status: "suggested", ai: suggestion as unknown as Record<string, unknown>, aiModel: res.model, aiTokens: tokens,
      clientId: suggestion.client.match === "existing" ? suggestion.client.clientId : item.clientId,
    }).where(current).returning({ id: inboxItem.id });
    if (!saved) return { skipped: "processed or edited while analyzing" };

    const confident = suggestion.client.match === "existing" && suggestion.client.confidence >= ai.value.autoApplyConfidence;
    if (!fromGroup && ai.value.autoApply && confident && suggestion.category !== "spam") {
      await applySuggestion(itemId, suggestion, { userId: item.userId, actionIndexes: suggestion.actions.map((_, i) => i), auto: true }).catch(() => undefined);
    }
    await afterAnalysis(itemId).catch((e) => console.error("afterAnalysis failed", e));
    return { status: "suggested", tokens, category: suggestion.category };
  } catch (e) {
    const message = (e as Error).message.slice(0, 500);
    await db.update(inboxItem).set({ status: "error", aiError: message }).where(current);
    await afterAnalysis(itemId).catch(() => undefined);
    throw e;
  }
}

/** Drop client ids the model invented and clamp numbers. */
export function sanitize(s: AiSuggestion, knownIds: string[]): AiSuggestion {
  const out = structuredClone(s);
  if (out.client.match === "existing" && (!out.client.clientId || !knownIds.includes(out.client.clientId))) {
    out.client.match = out.client.name ? "new" : "none";
    out.client.clientId = null;
    out.client.confidence = Math.min(out.client.confidence, 0.4);
  }
  out.client.confidence = Math.max(0, Math.min(1, out.client.confidence));
  out.actions = out.actions.slice(0, 5).map((a) => ({
    ...a,
    date: a.date && /^\d{4}-\d{2}-\d{2}$/.test(a.date) ? a.date : null,
    time: a.time && /^\d{2}:\d{2}$/.test(a.time) ? a.time : null,
    amount: typeof a.amount === "number" && isFinite(a.amount) && a.amount >= 0 ? a.amount : null,
  }));
  return out;
}
