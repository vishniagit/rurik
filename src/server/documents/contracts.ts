import "server-only";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, asc, eq, gte, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client, document, task, type ContractTerms } from "@/db/schema";
import { createMasker, passthrough, unmaskDeep } from "@/lib/ai/mask";
import { anthropicClient } from "@/lib/integrations/anthropic";
import { escHtml } from "@/lib/html";
import { getSetting } from "@/lib/settings/store";
import { moscowToUtc } from "@/lib/validation/crm";
import { logActivity } from "@/server/activity";
import { addDays, todayMsk } from "@/server/billing/service";

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function looksLikeContract(title: string, text: string | null) {
  const head = `${title}\n${(text ?? "").slice(0, 3000)}`;
  return /догов[оа]р|контракт|соглашени/i.test(head) && !/^\s*сч[её]т(\s|-|_|$)/i.test(title);
}

const termsSchema = z.object({
  isContract: z.boolean().describe("true, если это договор/контракт/доп. соглашение"),
  number: z.string().nullable(),
  signedOn: z.string().nullable().describe("дата договора YYYY-MM-DD"),
  endsOn: z.string().nullable().describe("дата окончания действия YYYY-MM-DD; если указан срок (например, «12 месяцев») — вычисли от даты договора"),
  autoRenewal: z.boolean().describe("продлевается автоматически, если ни одна сторона не заявила о расторжении"),
  noticeDays: z.number().nullable().describe("за сколько дней нужно уведомить о нежелании продлевать, если указано"),
  amount: z.number().nullable().describe("цена договора в рублях, если указана"),
  counterparty: z.string().nullable().describe("название второй стороны (не наша компания)"),
  counterpartyInn: z.string().nullable(),
  subject: z.string().nullable().describe("предмет договора одной фразой"),
});

/** Worker: find contract terms (end date, amount, auto-renewal) in a document's text with Claude. */
export async function analyzeContract(documentId: string, opts: { force?: boolean } = {}) {
  const [d] = await db.select().from(document).where(eq(document.id, documentId));
  if (!d?.textContent || d.deletedAt) return { skipped: "no text" };
  if (d.contract?.source === "manual" && !opts.force) return { skipped: "manual terms" };
  const ai = await getSetting("ai");
  if (!ai.value.enabled || !ai.secret.apiKey) return { skipped: "ai off" };
  const company = (await getSetting("company")).value;
  const masker = ai.value.maskPii ? createMasker() : passthrough;
  const res = await anthropicClient(ai.secret.apiKey, ai.value.proxyUrl).beta.messages.parse({
    model: ai.value.model, max_tokens: 2000, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default",
    output_config: { effort: "low", format: betaZodOutputFormat(termsSchema) },
    system: `Ты извлекаешь условия из договоров для CRM. Наша компания: ${company.name || "не указана"}${company.inn ? `, ИНН ${company.inn}` : ""}. Даты — в формате YYYY-MM-DD. Не выдумывай: если чего-то нет в тексте — null.`,
    messages: [{ role: "user", content: masker.mask(`Документ «${d.title}». Текст:\n${d.textContent.slice(0, 30_000)}`) }],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) return { skipped: "no answer" };
  const t = unmaskDeep(res.parsed_output, masker);
  const realDate = (x: string | null) => !!x && ISO.test(x) && !isNaN(new Date(`${x}T12:00:00Z`).getTime()) && new Date(`${x}T12:00:00Z`).toISOString().slice(0, 10) === x;
  if (!t.isContract) return { contract: false };
  const terms: ContractTerms = {
    number: t.number, signedOn: realDate(t.signedOn) ? t.signedOn : null, endsOn: realDate(t.endsOn) ? t.endsOn : null,
    autoRenewal: t.autoRenewal, noticeDays: t.noticeDays != null && t.noticeDays >= 0 && t.noticeDays < 400 ? Math.round(t.noticeDays) : null,
    amount: t.amount != null && isFinite(t.amount) && t.amount >= 0 ? t.amount : null, counterparty: t.counterparty,
    counterpartyInn: t.counterpartyInn && /^(\d{10}|\d{12})$/.test(t.counterpartyInn) ? t.counterpartyInn : null, subject: t.subject,
    source: "ai", checkedAt: new Date().toISOString(),
  };
  let clientId = d.clientId;
  // As with any automatic link: only files our own people put in.
  if (!clientId && terms.counterpartyInn && (d.source === "upload" || (d.source === "telegram" && d.createdBy))) {
    const [c] = await db.select({ id: client.id }).from(client).where(and(eq(client.inn, terms.counterpartyInn), isNull(client.deletedAt)));
    clientId = c?.id ?? null;
  }
  const endChanged = (d.contract?.endsOn ?? null) !== terms.endsOn;
  await db.update(document).set({ contract: terms, contractEnd: terms.endsOn, ...(endChanged ? { contractRemindedAt: null } : {}) }).where(eq(document.id, documentId));
  // Only into an empty place: a link made while Claude was reading stays.
  if (clientId && !d.clientId) await db.update(document).set({ clientId }).where(and(eq(document.id, documentId), isNull(document.clientId)));
  const { fileDocument } = await import("./folders");
  await fileDocument(documentId);
  if (clientId && terms.endsOn) {
    const { timelineTitle } = await import("./folders");
    const [now] = await db.select({ folderId: document.folderId }).from(document).where(eq(document.id, documentId));
    await logActivity({ clientId, type: "contract_terms", summary: `Договор «${await timelineTitle(now?.folderId, d.title)}» действует до ${terms.endsOn.split("-").reverse().join(".")}`, refType: "document", refId: documentId });
  }
  return { contract: true, endsOn: terms.endsOn };
}

/** Daily: contracts ending within 30 days → reminder + a task to renew; again at 7 days. */
export async function contractsTick() {
  const today = todayMsk();
  const rows = await db.select({ d: document, ownerId: client.ownerId, clientName: client.name }).from(document)
    .leftJoin(client, eq(client.id, document.clientId))
    .where(and(isNull(document.deletedAt), isNotNull(document.contractEnd), gte(document.contractEnd, today), lte(document.contractEnd, addDays(today, 30)),
      or(isNull(document.contractRemindedAt), and(lte(document.contractEnd, addDays(today, 7)), sql`${document.contractRemindedAt} < (${document.contractEnd}::date - 8)`))))
    .orderBy(asc(document.contractEnd));
  const { notifyUsers } = await import("@/server/notify");
  let n = 0;
  for (const { d, ownerId, clientName } of rows) {
    const end = d.contractEnd!;
    const days = Math.round((new Date(`${end}T12:00:00Z`).getTime() - new Date(`${today}T12:00:00Z`).getTime()) / 86_400_000);
    const { adminIds } = await import("@/server/notify");
    // A contract in a closed folder is announced to admins only, and gets no task that others could read.
    const { isRestricted } = await import("./folders");
    const closed = await isRestricted(d.folderId);
    const who = closed ? (await adminIds())[0] ?? null : ownerId ?? d.createdBy ?? (await adminIds())[0] ?? null;
    const auto = d.contract?.autoRenewal ? " (продлевается автоматически" + (d.contract.noticeDays ? `, уведомить за ${d.contract.noticeDays} дн.` : "") + ")" : "";
    await notifyUsers(closed ? await adminIds() : [who], "assigned", `📄 Через ${days} дн. заканчивается договор <b>${escHtml(d.title)}</b>${clientName ? ` — ${escHtml(clientName)}` : ""}${escHtml(auto)}`, `/documents/${d.id}`).catch(() => undefined);
    const title = `Продлить или закрыть договор «${d.title}»`.slice(0, 300);
    const [openTask] = await db.select({ id: task.id }).from(task).where(and(eq(task.title, title), eq(task.status, "open"))).limit(1);
    if (!d.contractRemindedAt && !openTask && !closed) {
      await db.insert(task).values({
        title, description: `Действует до ${end.split("-").reverse().join(".")}${auto}`,
        dueAt: moscowToUtc(addDays(end, -7) < today ? today : addDays(end, -7), "23:59"), assigneeId: who, clientId: d.clientId, dealId: d.dealId, priority: "high",
      });
    }
    await db.update(document).set({ contractRemindedAt: new Date() }).where(eq(document.id, d.id));
    n++;
  }
  return { reminded: n };
}

export async function listContracts(filter: "active" | "expiring" | "expired" | "all") {
  const today = todayMsk();
  const where = [isNull(document.deletedAt), isNotNull(document.contract)];
  const { currentScope, clientIdVisible } = await import("@/server/scope");
  const scope = await currentScope();
  if (scope) where.push(clientIdVisible(document.clientId, scope.owner)!);
  const { currentHiddenFolders, documentFolderVisible } = await import("./folders");
  const hidden = documentFolderVisible(await currentHiddenFolders());
  if (hidden) where.push(hidden);
  if (filter === "active") where.push(or(isNull(document.contractEnd), gte(document.contractEnd, today))!);
  if (filter === "expiring") where.push(gte(document.contractEnd, today), lte(document.contractEnd, addDays(today, 30)));
  if (filter === "expired") where.push(sql`${document.contractEnd} < ${today}`);
  return db.select({ id: document.id, title: document.title, contract: document.contract, contractEnd: document.contractEnd, clientId: document.clientId, clientName: client.name })
    .from(document).leftJoin(client, eq(client.id, document.clientId)).where(and(...where))
    .orderBy(sql`${document.contractEnd} asc nulls last`).limit(500);
}
