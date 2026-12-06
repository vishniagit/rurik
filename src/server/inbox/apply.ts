import { and, asc, eq, inArray, isNull, max } from "drizzle-orm";
import { db } from "@/db";
import { calendarEvent, client, contact, deal, document, inboxItem, mailMessage, mailThread, note, pipelineStage, task } from "@/db/schema";
import type { AiSuggestion } from "@/lib/ai/schema";
import { moscowToUtc } from "@/lib/validation/crm";
import { logActivity } from "@/server/activity";

export class AlreadyProcessedError extends Error {
  constructor() { super("Этот элемент уже разобран"); }
}

export type ClientChoice = { mode: "existing"; id: string } | { mode: "new"; name: string; inn?: string | null; email?: string | null; phone?: string | null } | { mode: "none" };

const SOURCE_LABEL = { email: "Почта", telegram: "Telegram", manual: "Вручную", document: "Документ" } as const;

/** Apply (possibly edited) AI suggestion: resolve/create client, link source, create selected actions. */
export async function applySuggestion(
  itemId: string,
  s: AiSuggestion,
  /** `actor`: the person accepting — the client used must be one they may work with («только свои клиенты»). */
  opts: { userId: string | null; actionIndexes: number[]; clientChoice?: ClientChoice; auto?: boolean; actor?: { id: string; role: string } },
) {
  const [item] = await db.select().from(inboxItem).where(eq(inboxItem.id, itemId));
  if (!item) throw new Error("Элемент не найден");
  const choice: ClientChoice =
    opts.clientChoice ??
    (s.client.match === "existing" && s.client.clientId
      ? { mode: "existing", id: s.client.clientId }
      : s.client.match === "new" && s.client.name
        ? { mode: "new", name: s.client.name, inn: s.client.inn, email: s.client.email, phone: s.client.phone }
        : { mode: "none" });

  let createdClientId: string | null = null;
  const { clientInScope } = await import("@/server/scope");
  if (opts.actor && choice.mode === "existing" && !(await clientInScope(opts.actor, choice.id))) throw new Error("Нет доступа к этому клиенту");
  const result = await db.transaction(async (tx) => {
    // Claim the item atomically: a second «Принять» (double click, web + Telegram) becomes a no-op.
    const claimed = await tx.update(inboxItem).set({ status: "done" })
      .where(and(eq(inboxItem.id, itemId), inArray(inboxItem.status, ["new", "suggested", "error", "analyzing"]))).returning({ id: inboxItem.id });
    if (!claimed.length) throw new AlreadyProcessedError();
    let clientId: string | null = null;
    if (choice.mode === "existing") clientId = choice.id;
    if (choice.mode === "new") {
      const inn = choice.inn && /^(\d{10}|\d{12})$/.test(choice.inn) ? choice.inn : null;
      const existing = inn ? (await tx.select({ id: client.id }).from(client).where(and(eq(client.inn, inn), isNull(client.deletedAt))))[0] : undefined;
      if (existing) {
        if (opts.actor && !(await clientInScope(opts.actor, existing.id))) throw new Error("Клиент с этим ИНН уже есть и закреплён за другим менеджером");
        clientId = existing.id;
      } else {
        const [c] = await tx.insert(client).values({
          name: choice.name.slice(0, 200), kind: inn?.length === 12 ? "person" : "company", inn,
          email: choice.email ?? null, phone: choice.phone ?? null, status: "lead", source: SOURCE_LABEL[item.source],
          ownerId: opts.userId, createdBy: opts.userId,
        }).returning({ id: client.id });
        clientId = c.id;
        createdClientId = c.id;
        await logActivity({ clientId, type: "client_created", summary: `${choice.name} (из разбора входящих)`, actorId: opts.userId }, tx);
      }
    }
    if (clientId && s.contactPerson?.name) {
      const email = s.contactPerson.email?.toLowerCase() ?? null;
      const [dup] = await tx.select({ id: contact.id }).from(contact)
        .where(and(eq(contact.clientId, clientId), email ? eq(contact.email, email) : eq(contact.name, s.contactPerson.name)));
      if (!dup) {
        await tx.insert(contact).values({
          clientId, name: s.contactPerson.name, position: s.contactPerson.position, email, phone: s.contactPerson.phone, createdBy: opts.userId,
        });
      }
    }

    if (clientId) {
      if (item.source === "email" && item.sourceRef) {
        const [m] = await tx.select({ threadId: mailMessage.threadId }).from(mailMessage).where(eq(mailMessage.id, item.sourceRef));
        if (m) {
          await tx.update(mailThread).set({ clientId }).where(eq(mailThread.id, m.threadId));
          await tx.update(mailMessage).set({ clientId }).where(and(eq(mailMessage.threadId, m.threadId), isNull(mailMessage.clientId)));
        }
      }
      if (item.documentIds.length) {
        await tx.update(document).set({ clientId }).where(and(inArray(document.id, item.documentIds), isNull(document.clientId)));
      }
    }

    const noteSource = item.source === "telegram" ? "telegram" : item.source === "email" ? "email" : "ai";
    const created: string[] = [];
    for (const i of opts.actionIndexes) {
      const a = s.actions[i];
      if (!a) continue;
      const text = a.details ? `${a.title}\n${a.details}` : a.title;
      if (a.type === "note" && clientId) {
        const [n] = await tx.insert(note).values({ clientId, body: text, source: noteSource, createdBy: opts.userId }).returning({ id: note.id });
        await logActivity({ clientId, type: "note_added", summary: text.slice(0, 280), refType: "note", refId: n.id, actorId: opts.userId }, tx);
        created.push("заметка");
      } else if (a.type === "task") {
        await tx.insert(task).values({
          title: a.title, description: a.details, clientId, assigneeId: item.userId ?? opts.userId, createdBy: opts.userId,
          dueAt: a.date ? moscowToUtc(a.date, a.time ?? "23:59") : null, dueHasTime: !!(a.date && a.time),
          priority: s.urgency === "high" ? "high" : "normal",
        });
        if (clientId) await logActivity({ clientId, type: "task_created", summary: a.title, actorId: opts.userId }, tx);
        created.push("задача");
      } else if (a.type === "event" && a.date) {
        const start = moscowToUtc(a.date, a.time ?? "10:00");
        await tx.insert(calendarEvent).values({
          title: a.title, description: a.details, startAt: start, endAt: new Date(start.getTime() + 60 * 60_000), allDay: !a.time,
          clientId, attendeeIds: [item.userId ?? opts.userId].filter(Boolean) as string[], source: "ai", createdBy: opts.userId,
        });
        if (clientId) await logActivity({ clientId, type: "event", summary: `${a.title} — ${a.date}${a.time ? ` ${a.time}` : ""}`, actorId: opts.userId }, tx);
        created.push("событие");
      } else if (a.type === "deal" && clientId) {
        const [stage] = await tx.select().from(pipelineStage).where(eq(pipelineStage.kind, "open")).orderBy(asc(pipelineStage.position)).limit(1);
        if (stage) {
          const [{ m }] = await tx.select({ m: max(deal.position) }).from(deal).where(eq(deal.stageId, stage.id));
          await tx.insert(deal).values({
            title: a.title, clientId, stageId: stage.id, amount: a.amount != null ? String(a.amount) : null, description: a.details,
            ownerId: item.userId ?? opts.userId, position: (m ?? 0) + 1, createdBy: opts.userId,
          });
          await logActivity({ clientId, type: "deal_created", summary: `Сделка «${a.title}» (${stage.name})`, actorId: opts.userId }, tx);
          created.push("сделка");
        }
      }
    }
    if (clientId) {
      await logActivity({ clientId, type: "ai", summary: `${opts.auto ? "Авторазбор" : "Разбор"}: ${s.summary}`.slice(0, 400), refType: "inbox_item", refId: itemId, actorId: opts.userId }, tx);
    }
    await tx.update(inboxItem).set({
      status: "done", clientId, processedAt: new Date(), processedBy: opts.auto ? null : opts.userId, autoApplied: !!opts.auto,
      ai: s as unknown as Record<string, unknown>,
    }).where(eq(inboxItem.id, itemId));
    return { clientId, created };
  });
  if (createdClientId) {
    const { getSetting } = await import("@/lib/settings/store");
    if ((await getSetting("dadata")).value.autoEnrich) {
      const { enrichClientInternal } = await import("@/server/registry");
      await enrichClientInternal(createdClientId, opts.userId).catch(() => undefined);
    }
    const { emitEvent } = await import("@/server/automations/emit");
    await emitEvent("client.created", { clientId: createdClientId });
  }
  return result;
}
