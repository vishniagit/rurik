"use server";

import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, client, contact, deal, mailMessage, note, pipelineStage, task } from "@/db/schema";
import { taskVisible } from "@/server/task-visible";
import { requireUser } from "@/lib/auth/session";
import { anthropicClient } from "@/lib/integrations/anthropic";
import { getSetting } from "@/lib/settings/store";
import { createMasker, passthrough } from "@/lib/ai/mask";

/** On-demand AI brief for a client card: where we are and what to do next. */
export async function summarizeClient(clientId: string): Promise<{ ok: boolean; text?: string; error?: string }> {
  const me = await requireUser();
  const { clientInScope } = await import("@/server/scope");
  if (!(await clientInScope(me, clientId))) return { ok: false, error: "Клиент не найден" };
  const { visibleAccountIds } = await import("@/server/mail/access");
  const accountIds = await visibleAccountIds(me);
  const ai = await getSetting("ai");
  if (!ai.secret.apiKey || !ai.value.enabled) return { ok: false, error: "AI не подключён — добавьте ключ в Настройки → Ключи и домен" };
  const [c] = await db.select().from(client).where(and(eq(client.id, clientId), isNull(client.deletedAt)));
  if (!c) return { ok: false, error: "Клиент не найден" };
  const [contacts, deals, tasks, notes, events, mails] = await Promise.all([
    db.select({ name: contact.name, position: contact.position }).from(contact).where(eq(contact.clientId, clientId)),
    db.select({ title: deal.title, amount: deal.amount, stage: pipelineStage.name, kind: pipelineStage.kind }).from(deal)
      .innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId)).where(and(eq(deal.clientId, clientId), isNull(deal.deletedAt))),
    db.select({ title: task.title, status: task.status, dueAt: task.dueAt }).from(task).where(and(eq(task.clientId, clientId), taskVisible(null))).orderBy(desc(task.createdAt)).limit(15),
    db.select({ body: note.body, at: note.createdAt }).from(note).where(eq(note.clientId, clientId)).orderBy(desc(note.createdAt)).limit(10),
    db.select({ type: activity.type, summary: activity.summary, at: activity.createdAt }).from(activity).where(eq(activity.clientId, clientId)).orderBy(desc(activity.createdAt)).limit(30),
    db.select({ dir: mailMessage.direction, subject: mailMessage.subject, snippet: mailMessage.snippet, at: mailMessage.date }).from(mailMessage)
      .where(and(eq(mailMessage.clientId, clientId), accountIds.length ? inArray(mailMessage.accountId, accountIds) : sql`false`)).orderBy(desc(mailMessage.date)).limit(8),
  ]);
  const masker = ai.value.maskPii ? createMasker() : passthrough;
  const ctx = masker.mask(JSON.stringify({ client: { name: c.name, status: c.status, source: c.source, tags: c.tags, description: c.description }, contacts, deals, tasks, notes, mails, events }));
  try {
    const res = await anthropicClient(ai.secret.apiKey, ai.value.proxyUrl).beta.messages.create({
      model: ai.value.model,
      max_tokens: 1500,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low" },
      system: `Ты помощник менеджера в CRM. Сегодня ${new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", dateStyle: "long" }).format(new Date())}. ${ai.value.instructions ?? ""}`,
      messages: [{ role: "user", content: `Данные о клиенте (JSON):\n${ctx}\n\nНапиши по-русски коротко (до 120 слов): 1) где мы сейчас с клиентом; 2) что важно помнить; 3) один-два конкретных следующих шага. Без вступлений, списком.` }],
    });
    if (res.stop_reason === "refusal") return { ok: false, error: "Модель отказалась отвечать" };
    const text = masker.unmask(res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim());
    return { ok: true, text };
  } catch (e) {
    return { ok: false, error: `Не удалось получить сводку: ${(e as Error).message}` };
  }
}
