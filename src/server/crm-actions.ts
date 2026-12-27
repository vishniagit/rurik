"use server";

import { directorOnly } from "@/lib/portal.mjs";
import { revalidatePath } from "next/cache";
import { and, asc, eq, inArray, isNull, max, ne, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, client, contact, deal, note, pipelineStage, task } from "@/db/schema";
import { requireRole, requireUser, requireWriter } from "@/lib/auth/session";
import {
  clientFormSchema, contactFormSchema, dealFormSchema, moscowToUtc, noteFormSchema, stageFormSchema, taskFormSchema, transferSchema,
} from "@/lib/validation/crm";
import { toFieldErrors, type FieldErrors } from "@/lib/validation/users";
import { audit, logActivity } from "@/server/activity";
import { escHtml } from "@/lib/html";
import { clientInScope, clientVisible, dealInScope, ownerScope, taskInScope } from "@/server/scope";
import { readCustom } from "@/server/custom-fields";
import { SEGMENTS } from "@/lib/crm/constants";

export type CrmResult<T = undefined> = {
  ok: boolean; error?: string; fieldErrors?: FieldErrors; message?: string; data?: T;
  /** A delegated task's assignee moved its deadline later: ask why and repeat with the reason. */
  needReason?: boolean;
  /** A delegated task's assignee finishes it: ask for the result (finishTaskWithResult). */
  needResult?: boolean;
};

const fe = (e: import("zod").ZodError) => ({ ok: false, fieldErrors: toFieldErrors(e) }) as const;
const revalidateCrm = (clientId?: string | null) => {
  revalidatePath("/clients");
  revalidatePath("/m/clients");
  revalidatePath("/documents/register");
  revalidatePath("/m/documents");
  if (clientId) revalidatePath(`/m/clients/${clientId}`);
  revalidatePath("/deals", "layout");
  revalidatePath("/tasks");
  if (clientId) revalidatePath(`/clients/${clientId}`);
};

// ---------------- Clients ----------------
export async function transferParties(input:unknown):Promise<CrmResult> {
  const me=await requireWriter();
  const parsed=transferSchema.safeParse(input);
  if(!parsed.success) return {ok:false,error:"Проверьте выбранные карточки и группу"};
  const {rows,destination,activate}=parsed.data;
  const scope=await ownerScope(me);
  const expected=new Map(rows.map(row=>[row.id,row]));
  const result=await db.transaction(async tx=>{
    const found: typeof rows = await tx.select({id:client.id,segment:client.segment,status:client.status}).from(client)
      .where(and(inArray(client.id,rows.map(r=>r.id)),isNull(client.deletedAt),clientVisible(scope)))
      .orderBy(asc(client.id)).for("update");
    if(found.length!==rows.length || found.some(r=>expected.get(r.id)?.segment!==r.segment || expected.get(r.id)?.status!==r.status))
      return {ok:false,error:"Одна из карточек изменилась или недоступна. Обновите список. Изменения не внесены."};
    const changed=found.filter(r=>activate || r.segment!==destination);
    if(!changed.length) return {ok:true,message:"Карточки уже в этой группе"};
    await tx.update(client).set({segment:destination,lastActivityAt:new Date(),...(activate?{status:"lead" as const}:{})})
      .where(inArray(client.id,changed.map(r=>r.id)));
    await tx.insert(activity).values(changed.map(r=>({
      clientId:r.id,actorId:me.id,type:"client_updated",
      summary:(activate?"Лид взят в работу. ":"")+SEGMENTS[r.segment]+" → "+SEGMENTS[destination],
      meta:{from:r.segment,to:destination,activated:activate},
    })));
    return {ok:true,message:"Обновлено карточек — "+changed.length};
  });
  if(result.ok) {
    revalidatePath("/clients","layout");
    revalidatePath("/documents/register");
    revalidatePath("/dashboard");
    revalidatePath("/m","layout");
  }
  return result;
}

export async function saveClient(id: string | null, form: FormData): Promise<CrmResult<{ id: string }>> {
  const me = await requireWriter();
  if (id && !(await clientInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const parsed = clientFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  const d = parsed.data;
  if (d.inn) {
    const [dup] = await db.select({ id: client.id, name: client.name }).from(client)
      .where(and(eq(client.inn, d.inn), isNull(client.deletedAt), id ? ne(client.id, id) : undefined));
    if (dup) return { ok: false, fieldErrors: { inn: `Клиент с этим ИНН уже есть: ${dup.name}` } };
  }
  const [current] = id ? await db.select({ custom: client.custom }).from(client).where(eq(client.id, id)) : [];
  const custom = await readCustom("client", form, current?.custom ?? {});
  if (Object.keys(custom.errors).length) return { ok: false, fieldErrors: custom.errors };
  const values = {
    custom: custom.values, segment: d.segment,
    kind: d.kind, name: d.name, legalName: d.legalName ?? null, inn: d.inn ?? null, kpp: d.kpp ?? null, ogrn: d.ogrn ?? null,
    phone: d.phone ?? null, email: d.email ?? null, website: d.website ?? null, address: d.address ?? null,
    description: d.description ?? null, status: d.status, source: d.source ?? null, tags: d.tags, emailDomains: d.emailDomains,
    ownerId: d.ownerId ?? null,
  };
  let clientId = id;
  const [before] = id ? await db.select({ inn: client.inn }).from(client).where(eq(client.id, id)) : [];
  if (id) {
    await db.update(client).set(values).where(eq(client.id, id));
    await logActivity({ clientId: id, type: "client_updated", summary: "Карточка клиента изменена", actorId: me.id });
  } else {
    const [row] = await db.insert(client).values({ ...values, ownerId: values.ownerId ?? me.id, createdBy: me.id }).returning({ id: client.id });
    clientId = row.id;
    await logActivity({ clientId, type: "client_created", summary: d.name, actorId: me.id });
    const { emitEvent } = await import("@/server/automations/emit");
    if (d.status !== "cold") await emitEvent("client.created", { clientId: clientId! });
  }
  if (d.status !== "cold" && d.inn && (!id || before?.inn !== d.inn)) {
    const { getSetting } = await import("@/lib/settings/store");
    if ((await getSetting("dadata")).value.autoEnrich) {
      const { enrichClientInternal } = await import("@/server/registry");
      // A changed ИНН means another company: its registry data replaces the old one instead of mixing.
      await enrichClientInternal(clientId!, me.id, { overwrite: !!id }).catch(() => undefined);
    }
  }
  revalidateCrm(clientId);
  return { ok: true, message: id ? "Сохранено" : "Клиент создан", data: { id: clientId! } };
}

export async function deleteClient(id: string): Promise<CrmResult> {
  const me = await requireRole("admin");
  const [c] = await db.update(client).set({ deletedAt: new Date() }).where(eq(client.id, id)).returning({ name: client.name });
  await audit(me.id, "client.delete", "client", id, { name: c?.name });
  revalidateCrm();
  return { ok: true, message: "Клиент удалён" };
}

export async function setClientStatus(id: string, status: "cold" | "lead" | "active" | "paused" | "archived"): Promise<CrmResult> {
  const me = await requireWriter();
  if (!clientFormSchema.shape.status.safeParse(status).success) return { ok: false, error: "Неизвестный статус" };
  if (!(await clientInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await db.update(client).set({ status }).where(eq(client.id, id));
  await logActivity({ clientId: id, type: "client_updated", summary: `Статус: ${{ cold: "холодный лид", lead: "потенциальный", active: "активный", paused: "на паузе", archived: "в архиве" }[status]}`, actorId: me.id });
  revalidateCrm(id);
  return { ok: true };
}

// ---------------- Contacts ----------------
export async function saveContact(clientId: string, id: string | null, form: FormData): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const parsed = contactFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  const d = parsed.data;
  const values = { name: d.name, position: d.position ?? null, phone: d.phone ?? null, email: d.email ?? null, telegram: d.telegram ?? null, note: d.note ?? null, isPrimary: d.isPrimary };
  await db.transaction(async (tx) => {
    if (d.isPrimary) await tx.update(contact).set({ isPrimary: false }).where(eq(contact.clientId, clientId));
    if (id) await tx.update(contact).set(values).where(and(eq(contact.id, id), eq(contact.clientId, clientId)));
    else {
      await tx.insert(contact).values({ ...values, clientId, createdBy: me.id });
      await logActivity({ clientId, type: "contact_added", summary: `${d.name}${d.position ? `, ${d.position}` : ""}`, actorId: me.id }, tx);
    }
  });
  revalidateCrm(clientId);
  return { ok: true, message: id ? "Контакт сохранён" : "Контакт добавлен" };
}

export async function deleteContact(clientId: string, id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await db.delete(contact).where(and(eq(contact.id, id), eq(contact.clientId, clientId)));
  revalidateCrm(clientId);
  return { ok: true, message: "Контакт удалён" };
}

// ---------------- Notes ----------------
export async function addNote(form: FormData): Promise<CrmResult> {
  const me = await requireWriter();
  const parsed = noteFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  const d = parsed.data;
  if (!(await clientInScope(me, d.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [n] = await db.insert(note).values({ clientId: d.clientId, dealId: d.dealId ?? null, body: d.body, createdBy: me.id }).returning({ id: note.id });
  await logActivity({ clientId: d.clientId, dealId: d.dealId, type: "note_added", summary: d.body.slice(0, 280), refType: "note", refId: n.id, actorId: me.id });
  revalidateCrm(d.clientId);
  return { ok: true };
}

export async function toggleNotePin(clientId: string, id: string, pinned: boolean): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  await db.update(note).set({ pinned }).where(and(eq(note.id, id), eq(note.clientId, clientId)));
  revalidateCrm(clientId);
  return { ok: true };
}

export async function deleteNote(clientId: string, id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await clientInScope(me, clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [n] = await db.select({ createdBy: note.createdBy }).from(note).where(eq(note.id, id));
  if (n && n.createdBy !== me.id && me.role !== "admin") return { ok: false, error: "Удалять чужие заметки может только администратор" };
  // The timeline keeps a copy of the text: it goes too, so a deleted note really disappears (also from summaries and the bot).
  const removed = await db.transaction(async (tx) => {
    const gone = await tx.delete(note).where(and(eq(note.id, id), eq(note.clientId, clientId))).returning({ id: note.id });
    if (gone.length) await tx.delete(activity).where(and(eq(activity.refType, "note"), eq(activity.refId, id)));
    return gone.length > 0;
  });
  if (removed) await audit(me.id, "note.delete", "note", id, { clientId });
  revalidateCrm(clientId);
  return { ok: true, message: "Заметка удалена" };
}

// ---------------- Deals ----------------
export async function saveDeal(id: string | null, form: FormData): Promise<CrmResult<{ id: string }>> {
  const me = await requireWriter();
  const parsed = dealFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  const d = parsed.data;
  if ((id && !(await dealInScope(me, id))) || !(await clientInScope(me, d.clientId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [stage] = await db.select().from(pipelineStage).where(eq(pipelineStage.id, d.stageId));
  if (!stage) return { ok: false, fieldErrors: { stageId: "Этап не найден" } };
  const [prevDeal] = id ? await db.select({ closedAt: deal.closedAt, custom: deal.custom, lossReason: deal.lossReason }).from(deal).where(eq(deal.id, id)) : [];
  const custom = await readCustom("deal", form, prevDeal?.custom ?? {});
  if (Object.keys(custom.errors).length) return { ok: false, fieldErrors: custom.errors };
  const values = {
    custom: custom.values, lossReason: stage.kind === "lost" ? prevDeal?.lossReason ?? null : null,
    title: d.title, clientId: d.clientId, stageId: d.stageId, amount: d.amount === undefined ? null : String(d.amount),
    expectedCloseDate: d.expectedCloseDate ?? null, ownerId: d.ownerId ?? me.id, description: d.description ?? null,
    // Keep the original close date when editing an already closed deal (reports group revenue by it).
    closedAt: stage.kind === "open" ? null : prevDeal?.closedAt ?? new Date(),
  };
  let dealId = id;
  if (id) {
    const [prev] = await db.select({ stageId: deal.stageId }).from(deal).where(eq(deal.id, id));
    await db.update(deal).set(values).where(eq(deal.id, id));
    if (prev && prev.stageId !== d.stageId) {
      await logActivity({ clientId: d.clientId, dealId: id, type: "deal_stage", summary: `«${d.title}» → ${stage.name}`, actorId: me.id });
      const { emitEvent } = await import("@/server/automations/emit");
      await emitEvent("deal.stage_changed", { dealId: id, clientId: d.clientId, stageId: d.stageId });
    }
  } else {
    const [{ m }] = await db.select({ m: max(deal.position) }).from(deal).where(eq(deal.stageId, d.stageId));
    const [row] = await db.insert(deal).values({ ...values, position: (m ?? 0) + 1, createdBy: me.id }).returning({ id: deal.id });
    dealId = row.id;
    await logActivity({ clientId: d.clientId, dealId, type: "deal_created", summary: `Сделка «${d.title}» (${stage.name})`, actorId: me.id });
  }
  revalidateCrm(d.clientId);
  return { ok: true, message: id ? "Сделка сохранена" : "Сделка создана", data: { id: dealId! } };
}

/** Kanban drop: put the deal at `index` within `stageId`, renumbering that column. */
export async function moveDeal(dealId: string, stageId: string, index: number): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await dealInScope(me, dealId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  let changed: { clientId: string } | null = null;
  await db.transaction(async (tx) => {
    const [d] = await tx.select().from(deal).where(eq(deal.id, dealId));
    if (!d) return;
    const [stage] = await tx.select().from(pipelineStage).where(eq(pipelineStage.id, stageId));
    if (!stage) return;
    const column = await tx.select({ id: deal.id }).from(deal)
      .where(and(eq(deal.stageId, stageId), isNull(deal.deletedAt), ne(deal.id, dealId))).orderBy(asc(deal.position));
    const ids = column.map((c) => c.id);
    ids.splice(Math.max(0, Math.min(index, ids.length)), 0, dealId);
    for (let i = 0; i < ids.length; i++) {
      await tx.update(deal).set(ids[i] === dealId ? { position: i, stageId, closedAt: stage.kind === "open" ? null : d.closedAt ?? new Date(), ...(stage.kind === "lost" ? {} : { lossReason: null }) } : { position: i }).where(eq(deal.id, ids[i]));
    }
    if (d.stageId !== stageId) {
      await logActivity({ clientId: d.clientId, dealId, type: "deal_stage", summary: `«${d.title}» → ${stage.name}`, actorId: me.id }, tx);
      changed = { clientId: d.clientId };
    }
  });
  if (changed) {
    const { emitEvent } = await import("@/server/automations/emit");
    await emitEvent("deal.stage_changed", { dealId, clientId: (changed as { clientId: string }).clientId, stageId });
  }
  revalidatePath("/deals");
  // Ask why, when a deal has just been lost.
  const [after] = await db.select({ kind: pipelineStage.kind, lossReason: deal.lossReason }).from(deal).innerJoin(pipelineStage, eq(pipelineStage.id, deal.stageId)).where(eq(deal.id, dealId));
  const { getSetting } = await import("@/lib/settings/store");
  const needReason = !!changed && after?.kind === "lost" && !after.lossReason && (await getSetting("crm")).value.askLossReason;
  return { ok: true, ...(needReason ? { message: "needReason" } : {}) };
}

export async function setLossReason(dealId: string, reason: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await dealInScope(me, dealId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const value = reason.trim().slice(0, 120) || null;
  const [d] = await db.update(deal).set({ lossReason: value }).where(eq(deal.id, dealId)).returning({ clientId: deal.clientId, title: deal.title });
  if (d && value) await logActivity({ clientId: d.clientId, dealId, type: "deal_stage", summary: `«${d.title}» — причина отказа: ${value}`, actorId: me.id });
  revalidatePath("/deals", "layout");
  return { ok: true, message: "Причина сохранена" };
}

export async function deleteDeal(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await dealInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [d] = await db.update(deal).set({ deletedAt: new Date() }).where(eq(deal.id, id)).returning({ clientId: deal.clientId, title: deal.title });
  await audit(me.id, "deal.delete", "deal", id, { title: d?.title });
  revalidateCrm(d?.clientId);
  return { ok: true, message: "Сделка удалена" };
}

// ---------------- Tasks ----------------
export async function saveTask(id: string | null, form: FormData): Promise<CrmResult> {
  const me = await requireWriter();
  if(directorOnly() && (id || form.get("clientId") || form.get("dealId")))return {ok:false,error:"Здесь доступны только задачи без привязки к CRM."};
  const parsed = taskFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  const d = parsed.data;
  if ((id && !(await taskInScope(me, id))) || !(await clientInScope(me, d.clientId)) || !(await dealInScope(me, d.dealId))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [prev] = id ? await db.select().from(task).where(eq(task.id, id)) : [];
  // A personal task is always the author's own: it cannot be delegated, and only one's own task can become personal.
  const isPrivate = d.personal ?? prev?.isPrivate ?? false;
  if (d.personal && !prev?.isPrivate && me.role !== "admin") return { ok: false, error: "Личные задачи есть только у руководителя" };
  if (isPrivate && prev && !prev.isPrivate && prev.createdBy !== me.id) return { ok: false, error: "Личной можно сделать только задачу, которую вы поставили сами" };
  const assigneeId = isPrivate ? me.id : d.assigneeId ?? me.id;
  const { reviewerAfterSave, planDueChange, announcePostpone, delegationText, delegationButtons } = await import("@/server/task-flow");
  const reviewBy = reviewerAfterSave(prev, assigneeId, isPrivate, me.id);
  const values = {
    title: d.title, description: d.description ?? null, priority: d.priority,
    dueAt: d.dueDate ? moscowToUtc(d.dueDate, d.dueTime ?? "23:59") : null, dueHasTime: !!(d.dueDate && d.dueTime),
    assigneeId, clientId: d.clientId ?? null, dealId: d.dealId ?? null, remindedAt: null,
    recurrence: d.dueDate ? d.recurrence ?? null : null, isPrivate, reviewBy,
  };
  // A delegated task has a deadline — otherwise nobody can tell it is late.
  if (reviewBy && !values.dueAt) return { ok: false, fieldErrors: { dueDate: "У поручения должен быть срок" }, error: "У поручения должен быть срок" };
  if (id && prev) {
    const plan = planDueChange({ ...prev, reviewBy, assigneeId }, values.dueAt, me, String(form.get("postponeReason") ?? ""));
    if (!plan.ok) return { ok: false, error: plan.error, needReason: plan.needReason };
    // Someone new got the task: their «Принял» is still to come.
    const handover = prev.assigneeId !== assigneeId;
    await db.update(task).set({ ...values, ...plan.patch, ...(handover ? { ackAt: null } : {}) }).where(eq(task.id, id));
    if (isPrivate && !prev.isPrivate) await forgetTaskInFeed(id);
    await announcePostpone({ ...prev, reviewBy, assigneeId }, plan.postponed, me, values.dueHasTime);
    if (handover && assigneeId !== me.id && reviewBy) {
      const { notifyUsers } = await import("@/server/notify");
      await notifyUsers([assigneeId], "assigned", delegationText(me.name, d.title, values.dueAt, values.dueHasTime), "/tasks", delegationButtons(id)).catch(() => undefined);
    }
  } else {
    const [t] = await db.insert(task).values({ ...values, createdBy: me.id, ackAt: reviewBy ? null : new Date() }).returning({ id: task.id });
    if (isPrivate) {
      revalidateCrm(values.clientId);
      return { ok: true, message: "Личная задача создана" };
    }
    if (values.assigneeId && values.assigneeId !== me.id) {
      const { notifyUsers } = await import("@/server/notify");
      await notifyUsers([values.assigneeId], "assigned", delegationText(me.name, d.title, values.dueAt, values.dueHasTime), "/tasks", delegationButtons(t.id)).catch(() => undefined);
    }
    if (values.clientId) await logActivity({ clientId: values.clientId, dealId: values.dealId, type: "task_created", summary: d.title, refType: "task", refId: t.id, actorId: me.id });
  }
  revalidateCrm(values.clientId);
  return { ok: true, message: id ? "Задача сохранена" : "Задача создана" };
}

/** A task turned personal disappears from the client's feed («Задача создана: …» there is read by the team). */
async function forgetTaskInFeed(id: string) {
  await db.delete(activity).where(and(eq(activity.refType, "task"), eq(activity.refId, id)));
}

/** Importance and «личная» from the leader app's task sheet. */
export async function setTaskMeta(id: string, patch: { priority?: "low" | "normal" | "high"; personal?: boolean }): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (patch.priority !== undefined && !["low", "normal", "high"].includes(patch.priority)) return { ok: false, error: "Неверная важность" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const [t] = await db.select({ isPrivate: task.isPrivate, createdBy: task.createdBy, clientId: task.clientId }).from(task).where(eq(task.id, id));
  if (!t) return { ok: false, error: "Задача не найдена" };
  const set: Partial<typeof task.$inferInsert> = {};
  if (patch.priority) set.priority = patch.priority;
  if (patch.personal !== undefined && patch.personal !== t.isPrivate) {
    if (patch.personal && me.role !== "admin") return { ok: false, error: "Личные задачи есть только у руководителя" };
    if (patch.personal && t.createdBy !== me.id) return { ok: false, error: "Личной можно сделать только задачу, которую вы поставили сами" };
    set.isPrivate = patch.personal;
    if (patch.personal) set.assigneeId = me.id;
  }
  if (!Object.keys(set).length) return { ok: true };
  await db.update(task).set(set).where(eq(task.id, id));
  if (set.isPrivate) await forgetTaskInFeed(id);
  revalidateCrm(t.clientId);
  revalidatePath("/m", "layout");
  return { ok: true, message: patch.personal === true ? "Теперь задача личная — её видите только вы" : patch.personal === false ? "Задача снова видна команде" : "Важность изменена" };
}

export async function toggleTask(id: string, done: boolean): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [cur] = await db.select().from(task).where(eq(task.id, id));
  const { needsResult } = await import("@/server/task-flow");
  // A delegated task is finished with a result, which goes to whoever set it (see finishTaskWithResult).
  if (done && cur && needsResult(cur, me.id)) return { ok: false, needResult: true, error: "Напишите, что сделано" };
  // A task on review is closed by accepting it.
  if (done && cur?.status === "review") return acceptTaskWork(id);
  // Taking it back from review is the assignee's; whoever checks it returns it with a comment.
  if (!done && cur?.status === "review" && cur.assigneeId !== me.id) return { ok: false, error: "Чтобы вернуть на доработку, нажмите «Вернуть» и напишите, что доделать" };
  const { setTaskDone } = await import("@/server/tasks");
  const t = await setTaskDone(id, done, me.id);
  revalidateCrm(t?.clientId);
  return { ok: true };
}

/**
 * Drag on the task board: a new day (the time of day stays if the task had one) or no date. A recurring task is moved
 * through postponeTask, which keeps the series on schedule.
 */
export async function moveTaskTo(id: string, date: string | null, reason?: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id) || (date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(date))) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const [t] = await db.select().from(task).where(eq(task.id, id));
  if (!t || t.status !== "open") return { ok: false, error: "Задача уже закрыта" };
  const { planDueChange, announcePostpone } = await import("@/server/task-flow");
  if (date === null) {
    if (t.recurrence) return { ok: false, error: "У повторяющейся задачи должен быть срок" };
    const plan = planDueChange(t, null, me);
    if (!plan.ok) return { ok: false, error: plan.error };
    await db.update(task).set({ dueAt: null, dueHasTime: false, remindedAt: null }).where(eq(task.id, id));
  } else {
    const time = t.dueHasTime && t.dueAt ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit", hour12: false }).format(t.dueAt) : "23:59";
    const dueAt = moscowToUtc(date, time);
    const plan = planDueChange(t, dueAt, me, reason);
    if (!plan.ok) return { ok: false, error: plan.error, needReason: plan.needReason };
    if (t.recurrence) {
      const { postponeTask } = await import("@/server/tasks");
      await postponeTask(id, dueAt, t.dueHasTime, plan.patch);
    } else {
      await db.update(task).set({ ...plan.patch, dueAt, remindedAt: null }).where(eq(task.id, id));
    }
    await announcePostpone(t, plan.postponed, me, t.dueHasTime);
  }
  revalidateCrm(t.clientId);
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  return { ok: true, message: date ? `Перенесено на ${date.split("-").reverse().slice(0, 2).join(".")}` : "Срок снят" };
}

/** «Создать задачу» from the command palette: date and client are taken from the phrase. */
export async function quickTask(text: string): Promise<CrmResult> {
  const me = await requireWriter();
  const clean = text.trim();
  if (clean.length < 2 || clean.length > 300) return { ok: false, error: "Напишите, что сделать" };
  const { createTaskFromText } = await import("@/server/tasks");
  const r = await createTaskFromText(me.id, clean, { scopeOwner: await ownerScope(me) });
  revalidateCrm(r.task.clientId);
  const when = r.parsed.date ? ` на ${r.parsed.date.split("-").reverse().join(".")}${r.parsed.time ? ` в ${r.parsed.time}` : ""}` : "";
  return { ok: true, message: `Задача создана${when}${r.clientName ? ` · ${r.clientName}` : ""}` };
}

/** Title and due day/time from the leader app's task sheet (a recurring task keeps its series on schedule). */
export async function editTaskBasics(id: string, d: { title: string; date: string | null; time: string | null; reason?: string }): Promise<CrmResult> {
  const me = await requireWriter();
  const title = (d.title ?? "").trim();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (title.length < 1 || title.length > 300) return { ok: false, error: "Напишите, что сделать" };
  if ((d.date !== null && !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) || (d.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.time))) return { ok: false, error: "Проверьте дату и время" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const [t] = await db.select().from(task).where(eq(task.id, id));
  if (!t || t.status !== "open") return { ok: false, error: "Задача уже закрыта" };
  if (t.recurrence && !d.date) return { ok: false, error: "У повторяющейся задачи должен быть срок" };
  const dueAt = d.date ? moscowToUtc(d.date, d.time ?? "23:59") : null;
  const dueHasTime = !!(d.date && d.time);
  const moved = +(dueAt ?? 0) !== +(t.dueAt ?? 0) || dueHasTime !== t.dueHasTime;
  const { planDueChange, announcePostpone } = await import("@/server/task-flow");
  const plan = moved ? planDueChange(t, dueAt, me, d.reason) : null;
  if (plan && !plan.ok) return { ok: false, error: plan.error, needReason: plan.needReason };
  if (title !== t.title) await db.update(task).set({ title }).where(eq(task.id, id));
  if (plan?.ok && t.recurrence && dueAt) {
    const { postponeTask } = await import("@/server/tasks");
    await postponeTask(id, dueAt, dueHasTime, plan.patch);
  } else if (plan?.ok) {
    await db.update(task).set({ ...plan.patch, dueAt, dueHasTime, remindedAt: null }).where(eq(task.id, id));
  }
  if (plan?.ok) await announcePostpone(t, plan.postponed, me, dueHasTime);
  revalidateCrm(t.clientId);
  revalidatePath("/calendar");
  revalidatePath("/dashboard");
  return { ok: true, message: "Задача сохранена" };
}

/** «Напомнить» about a delegated task: a nudge to the assignee in Рюрик, push and Telegram — at most once an hour per task. */
export async function nudgeTask(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const [t] = await db.select({ title: task.title, assigneeId: task.assigneeId, status: task.status, isPrivate: task.isPrivate, dueAt: task.dueAt, dueHasTime: task.dueHasTime }).from(task).where(eq(task.id, id));
  if (!t || t.status !== "open") return { ok: false, error: "Задача уже закрыта" };
  if (!t.assigneeId || t.assigneeId === me.id || t.isPrivate) return { ok: false, error: "Напомнить можно только о задаче, поручённой другому" };
  const { redis } = await import("@/lib/redis");
  if ((await redis().set(`ryurik:nudge:${id}`, String(Date.now()), "EX", 3600, "NX")) !== "OK") return { ok: false, error: "Уже напомнили — повторить можно через час" };
  const { notifyUsers } = await import("@/server/notify");
  const when = t.dueAt ? `\nСрок: ${new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "long", ...(t.dueHasTime ? { hour: "2-digit", minute: "2-digit" } : {}) }).format(t.dueAt)}` : "";
  const n = await notifyUsers([t.assigneeId], "assigned", `🔔 ${escHtml(me.name)} напоминает о задаче: <b>${escHtml(t.title)}</b>${when}`, "/tasks");
  await audit(me.id, "task.nudge", "task", id, {});
  return { ok: true, message: n ? "Напомнили — в Рюрике и в Telegram" : "Напомнили в Рюрике" };
}

/** The assignee of a delegated task finishes it: the result goes for review. */
export async function finishTaskWithResult(id: string, result: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const { submitTask } = await import("@/server/task-flow");
  const r = await submitTask(id, me, result);
  revalidateTasks();
  return r;
}

/** Whoever set the task accepts the result: done. */
export async function acceptTaskWork(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const { acceptTask } = await import("@/server/task-flow");
  const r = await acceptTask(id, me);
  revalidateTasks();
  return r;
}

/** …or returns it with what to fix. */
export async function returnTaskWork(id: string, note: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const { returnTask } = await import("@/server/task-flow");
  const r = await returnTask(id, me, note);
  revalidateTasks();
  return r;
}

/** «Принял в работу». */
export async function acknowledgeTask(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, error: "Неверные данные" };
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этой задаче" };
  const { ackTask } = await import("@/server/task-flow");
  const r = await ackTask(id, me);
  revalidateTasks();
  return r;
}

function revalidateTasks() {
  revalidatePath("/tasks");
  revalidatePath("/dashboard");
  revalidatePath("/m", "layout");
}

export async function deleteTask(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!(await taskInScope(me, id))) return { ok: false, error: "Нет доступа к этому клиенту" };
  const [t] = await db.delete(task).where(eq(task.id, id)).returning({ clientId: task.clientId });
  revalidateCrm(t?.clientId);
  return { ok: true, message: "Задача удалена" };
}

// ---------------- Pipeline settings (admin) ----------------
export async function saveStage(id: string | null, form: FormData): Promise<CrmResult> {
  const me = await requireRole("admin");
  const parsed = stageFormSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return fe(parsed.error);
  if (id) await db.update(pipelineStage).set(parsed.data).where(eq(pipelineStage.id, id));
  else {
    const [{ m }] = await db.select({ m: max(pipelineStage.position) }).from(pipelineStage);
    await db.insert(pipelineStage).values({ ...parsed.data, position: (m ?? 0) + 1 });
  }
  await audit(me.id, id ? "stage.update" : "stage.create", "pipeline_stage", id ?? undefined, parsed.data);
  revalidatePath("/settings/pipeline");
  revalidatePath("/deals");
  return { ok: true, message: "Этап сохранён" };
}

export async function moveStage(id: string, dir: -1 | 1): Promise<CrmResult> {
  await requireRole("admin");
  const stages = await db.select().from(pipelineStage).orderBy(asc(pipelineStage.position), asc(pipelineStage.createdAt));
  const i = stages.findIndex((s) => s.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= stages.length) return { ok: true };
  [stages[i], stages[j]] = [stages[j], stages[i]];
  await db.transaction(async (tx) => {
    for (let k = 0; k < stages.length; k++) await tx.update(pipelineStage).set({ position: k }).where(eq(pipelineStage.id, stages[k].id));
  });
  revalidatePath("/settings/pipeline");
  revalidatePath("/deals");
  return { ok: true };
}

export async function deleteStage(id: string): Promise<CrmResult> {
  const me = await requireRole("admin");
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(deal).where(and(eq(deal.stageId, id), isNull(deal.deletedAt)));
  if (n > 0) return { ok: false, error: `На этапе ${n} сделок — сначала перенесите их` };
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(pipelineStage);
  if (total <= 1) return { ok: false, error: "Нужен хотя бы один этап" };
  await db.delete(pipelineStage).where(eq(pipelineStage.id, id));
  await audit(me.id, "stage.delete", "pipeline_stage", id);
  revalidatePath("/settings/pipeline");
  revalidatePath("/deals");
  return { ok: true, message: "Этап удалён" };
}

// ---------------- Dictionaries (admin) ----------------
export async function addDictionaryItem(dictionaryName: "client_source" | "client_tag" | "deal_loss_reason", value: string): Promise<CrmResult> {
  const me = await requireRole("admin");
  const v = value.trim();
  if (!v || v.length > 60) return { ok: false, error: "Значение от 1 до 60 символов" };
  const { dictionaryItem } = await import("@/db/schema");
  const [{ m }] = await db.select({ m: max(dictionaryItem.position) }).from(dictionaryItem).where(eq(dictionaryItem.dictionary, dictionaryName));
  await db.insert(dictionaryItem).values({ dictionary: dictionaryName, value: v, position: (m ?? 0) + 1 });
  await audit(me.id, "dictionary.add", dictionaryName, undefined, { value: v });
  revalidatePath("/settings/pipeline");
  revalidatePath("/settings/crm");
  return { ok: true };
}

export async function removeDictionaryItem(id: string): Promise<CrmResult> {
  const me = await requireRole("admin");
  const { dictionaryItem } = await import("@/db/schema");
  await db.delete(dictionaryItem).where(eq(dictionaryItem.id, id));
  await audit(me.id, "dictionary.remove", "dictionary_item", id);
  revalidatePath("/settings/pipeline");
  revalidatePath("/settings/crm");
  return { ok: true };
}

// ---------------- Global search (command palette) ----------------
export async function globalSearch(q: string) {
  const me = await requireUser();
  const { searchEverything } = await import("@/server/crm");
  if (q.trim().length < 2) return { clients: [], deals: [], tasks: [], docs: [], mail: [], billing: [], articles: [] } as Awaited<ReturnType<typeof searchEverything>>;
  const { visibleAccountIds } = await import("@/server/mail/access");
  const { ownerScope } = await import("@/server/scope");
  const { hiddenFolderIds } = await import("@/server/documents/folders");
  return searchEverything(q, await visibleAccountIds(me), await ownerScope(me), await hiddenFolderIds(me), me.id);
}

// ---------------- Merge duplicate clients ----------------
export async function mergeClients(sourceId: string, targetId: string): Promise<CrmResult> {
  const me = await requireRole("admin");
  if (sourceId === targetId) return { ok: false, error: "Выберите другого клиента" };
  const { billingDoc, calendarEvent, clientChat, consultation, document, inboxItem, mailMessage, mailThread, payment, servicePackage } = await import("@/db/schema");
  const [src] = await db.select().from(client).where(and(eq(client.id, sourceId), isNull(client.deletedAt)));
  const [dst] = await db.select().from(client).where(and(eq(client.id, targetId), isNull(client.deletedAt)));
  if (!src || !dst) return { ok: false, error: "Клиент не найден" };
  await db.transaction(async (tx) => {
    for (const t of [contact, deal, task, note, document, mailThread, mailMessage, calendarEvent, inboxItem, billingDoc, payment, consultation, servicePackage, clientChat] as const) {
      await tx.update(t).set({ clientId: targetId } as never).where(eq((t as typeof contact).clientId, sourceId));
    }
    const { activity } = await import("@/db/schema");
    await tx.update(activity).set({ clientId: targetId }).where(eq(activity.clientId, sourceId));
    const fill = <K extends keyof typeof dst>(k: K) => (dst[k] ?? src[k]) as (typeof dst)[K];
    await tx.update(client).set({
      legalName: fill("legalName"), inn: dst.inn ?? null, kpp: fill("kpp"), ogrn: fill("ogrn"), phone: fill("phone"), email: fill("email"),
      website: fill("website"), address: fill("address"), description: [dst.description, src.description].filter(Boolean).join("\n\n") || null,
      tags: [...new Set([...dst.tags, ...src.tags])], custom: { ...src.custom, ...dst.custom }, emailDomains: [...new Set([...dst.emailDomains, ...src.emailDomains])],
    }).where(eq(client.id, targetId));
    if (!dst.inn && src.inn) await tx.update(client).set({ inn: null }).where(eq(client.id, sourceId));
    if (!dst.inn && src.inn) await tx.update(client).set({ inn: src.inn }).where(eq(client.id, targetId));
    await tx.update(client).set({ deletedAt: new Date() }).where(eq(client.id, sourceId));
    await logActivity({ clientId: targetId, type: "client_updated", summary: `Объединён с «${src.name}»`, actorId: me.id }, tx);
  });
  await (await import("@/server/documents/folders")).mergeClientFolders(sourceId, targetId);
  await audit(me.id, "client.merge", "client", targetId, { from: src.name, fromId: sourceId });
  revalidateCrm(targetId);
  return { ok: true, message: `«${src.name}» объединён с «${dst.name}»` };
}
