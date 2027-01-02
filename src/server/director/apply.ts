import { and, eq, isNull, or } from "drizzle-orm";
import { directorRecord as rec, directorReceipt as receipt, task, notification, user } from "@/db/schema";
import { type Card, type Context, DirectorError, labels, type Source } from "@/lib/director/types";
import { validate } from "@/lib/director/plan";
import { access, admin, allowed, check, live, type Tx, type Actor } from "./access";
import { reviewerAfterSave, planDueChange } from "../task-flow";
import { db } from "@/db";
export async function saveWork(
  tx: Tx,
  c: Context,
  sourceId: string,
  body: string,
  dependencies: Source[],
  taskId?: string,
) {
  check(body.trim() && dependencies.every((s) => live(s, c)));
  check(
    dependencies.every((s) => s.projectId === c.projectId),
    "Сохраните результат в исходном проекте.",
  );
  check(!taskId || c.tasks.some((t) => t.id === taskId && t.projectId === c.projectId && !t.personal));
  access(c.me, c.projectId, c.projects, true);
  const [saved] = await tx
    .insert(rec)
    .values({
      projectId: c.projectId,
      createdBy: c.me,
      sourceId,
      title: (body.split("\n").find((t) => t.trim().length > 12) ?? "Рабочий результат").slice(0, 120),
      kind: "work",
      body,
      dependencies,
      taskId,
    })
    .returning();
  return saved;
}
export async function changeMemory(tx: Tx, c: Context, id: string, title?: string, sourceId?: string) {
  const old = c.records.find(
    (m) => m.id === id && m.status === "confirmed" && Object.hasOwn(labels, m.kind) && m.kind !== "work",
  );
  check(old);
  access(c.me, old.projectId, c.projects, true);
  const [row] = await tx
    .update(rec)
    .set(title ? { status: "replaced" } : { deletedAt: new Date() })
    .where(and(eq(rec.id, id), eq(rec.status, "confirmed"), isNull(rec.deletedAt)))
    .returning();
  check(row);
  if (!title) return;
  const [next] = await tx
    .insert(rec)
    .values({
      createdBy: c.me,
      previous: id,
      version: old.version + 1,
      sourceId,
      projectId: old.projectId,
      title,
      kind: old.kind,
    })
    .returning();
  return next;
}
export async function execute(tx: Tx, actor: Actor, c: Context, item: Card, turnId: string, automatic = false) {
  const i = validate(item, c);
  check(!i.missing.length && !i.dependencies?.some((s) => !live(s, c)), "Требуется уточнение.");
  const p = access(c.me, i.projectId, c.projects, true);
  const base = { createdBy: c.me, sourceId: i.source, turnId, itemId: i.id, projectId: i.projectId, automatic };
  if (i.kind === "task") {
    const assigneeId = i.assignee;
    check(assigneeId);
    const [who] = await tx
      .select()
      .from(user)
      .where(and(eq(user.id, assigneeId), or(eq(user.banned, false), isNull(user.banned))))
      .for("share");
    check(who && who.role !== "observer");
    const dueAt = i.date ? new Date(i.date + "T" + (i.time || "23:59") + ":00+03:00") : null;
    const updating = i.choice === "update";
    check(!updating || (i.similar && i.similar === item.similar), "Похожая задача изменилась");
    let id: string;
    if (updating && i.similar) {
      const [old] = await tx.select().from(task).where(eq(task.id, i.similar)).for("update");
      check(
        old &&
          old.status === "open" &&
          old.assigneeId === assigneeId &&
          old.isPrivate === i.personal &&
          !old.recurrence &&
          (!old.reviewBy || old.reviewBy === c.me),
        "Измените задачу в CRM.",
      );
      const plan = planDueChange(old, dueAt ?? old.dueAt, actor);
      check(plan.ok, "Уточните причину переноса в задаче.");
      await tx
        .update(task)
        .set({ ...plan.patch, title: i.title, ...(dueAt ? { dueAt, dueHasTime: !!i.time, remindedAt: null } : {}) })
        .where(eq(task.id, old.id));
      id = old.id;
    } else {
      const reviewBy = reviewerAfterSave(undefined, assigneeId, i.personal, c.me);
      check(!reviewBy || dueAt, "Укажите срок поручения.");
      const [created] = await tx
        .insert(task)
        .values({
          createdBy: c.me,
          assigneeId,
          reviewBy,
          ackAt: reviewBy ? null : new Date(),
          isPrivate: i.personal,
          title: i.title,
          dueAt,
          dueHasTime: !!i.time,
          clientId: p?.clientId,
          dealId: p?.dealId,
        })
        .returning({ id: task.id });
      id = created.id;
    }
    const assigned = assigneeId !== c.me;
    const [result] = await tx
      .insert(receipt)
      .values({
        ...base,
        taskId: id,
        action: updating ? "Задача обновлена" : "Задача создана",
        recipient: assigned ? assigneeId : null,
        notice: assigned ? "queued" : "none",
      })
      .returning();
    return result;
  }
  const record =
    i.kind === "replace" || i.kind === "forget"
      ? await changeMemory(tx, c, i.target!, i.kind === "forget" ? undefined : i.title, i.source)
      : i.kind === "work"
        ? await saveWork(tx, c, i.source, i.title, i.dependencies || [], i.target)
        : (
            await tx
              .insert(rec)
              .values({ createdBy: c.me, sourceId: i.source, projectId: i.projectId, title: i.title, kind: i.kind })
              .returning()
          )[0];
  const [result] = await tx
    .insert(receipt)
    .values({
      ...base,
      recordId: record?.id,
      action: i.kind === "forget" ? "Запись удалена" : i.kind === "replace" ? "Запись заменена" : labels[i.kind],
    })
    .returning();
  return result;
}
// The PostgreSQL receipt is the outbox. Its primary key is also the unique in-app notification ID.
export async function deliver(id: string, actor: Actor) {
  try {
    await db.transaction(async (tx) => {
      await admin(tx, actor.id);
      const [r] = await tx
        .select()
        .from(receipt)
        .where(and(eq(receipt.id, id), eq(receipt.createdBy, actor.id), isNull(receipt.deletedAt)))
        .for("update");
      if (!r?.recipient || !r.taskId || r.notice === "sent") return;
      access(actor.id, r.projectId, await allowed(tx, actor.id, true), true);
      const [t] = await tx.select().from(task).where(eq(task.id, r.taskId)).for("share");
      const [u] = await tx.select().from(user).where(eq(user.id, r.recipient));
      check(u && !u.banned && t && !t.isPrivate && t.assigneeId === r.recipient && t.status === "open");
      await tx
        .insert(notification)
        .values({
          id: r.id,
          title: (actor.name + " · " + r.action).slice(0, 200),
          body: t.title,
          userId: r.recipient,
          kind: "assigned",
          url: `/tasks?task=${t.id}`,
        })
        .onConflictDoNothing();
      await tx.update(receipt).set({ notice: "sent" }).where(eq(receipt.id, id));
    });
  } catch {
    await db
      .update(receipt)
      .set({ notice: "failed" })
      .where(and(eq(receipt.id, id), eq(receipt.createdBy, actor.id), eq(receipt.notice, "queued")))
      .catch(() => undefined);
  }
}
export async function batch(
  tx: Tx,
  actor: Actor,
  c: Context,
  items: Card[],
  ids: string[],
  turnId: string,
  auto: boolean,
) {
  const done: string[] = [],
    notices: string[] = [],
    lines: string[] = [];
  check(
    ids.every((id) => items.some((i) => i.id === id)) && new Set(ids).size === ids.length,
    "Состав разбора изменился.",
  );
  for (const item of items.filter((i) => ids.includes(i.id))) {
    try {
      const result = await tx.transaction((inner) => execute(inner, actor, c, item, turnId, auto));
      done.push(item.id);
      if (result.recipient) notices.push(result.id);
      lines.push(
        "№ " +
          item.n +
          " · " +
          result.action +
          " · " +
          (c.projects.find((p) => p.id === item.projectId)?.name ?? (item.personal ? "Личное" : "Общие")),
      );
      if (result.taskId)
        c.tasks.push({
          id: result.taskId,
          projectId: item.projectId,
          title: item.title,
          personal: item.personal,
          assignee: item.assignee,
          date: item.date,
          time: item.time,
          status: "open",
          overdue: false,
          reviewer: null,
        });
    } catch (e) {
      lines.push(
        "№ " + item.n + " · Остался в разборе. " + (e instanceof DirectorError ? e.message : "Повторите сохранение."),
      );
    }
  }
  return { items: items.filter((i) => !done.includes(i.id)), notices, answer: lines.join("\n"), done };
}
