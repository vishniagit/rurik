import { directorOnly } from "@/lib/portal.mjs";
import { and, desc, eq, inArray, isNull, lt, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { answer as dayAnswer } from "@/app/(app)/day/dialog";
import { dayKey, dayStart, dayEnd, hm, dayTitle, addDays } from "@/app/m/dates";
import { calendarEvent } from "@/db/schema";
import {
  directorChat as chat,
  directorProject as project,
  directorTurn as turn,
  directorSettings as prefs,
  directorRecord as rec,
  directorReceipt as receipt,
  user,
  client,
  deal,
  document,
  task,
} from "@/db/schema";
import {
  projectInput,
  voiceConfirm,
  materialKinds,
  type RequestData,
  type Source,
  type Command,
  type View,
} from "@/lib/director/types";
import { projectForName, projectIntent } from "@/lib/director/project-intent";
import { quickReply } from "@/lib/director/quick-reply";
import { specialistRequest } from "@/lib/director/agents";
import { taskDialog } from "@/lib/director/task-dialog";
import { parse, amend, counts, automaticTask, validate, selectedNumbers } from "@/lib/director/plan";
import { state, admin, allowed, access, check, context, live, type Actor, type Tx } from "./access";
import { batch, changeMemory, deliver, saveWork } from "./apply";
import { canRefine, model, refine, reply } from "./reply";
import { queueExtract } from "./files";
import { redis } from "@/lib/redis";
import { agendaRequest } from "./brief";
import { abortAnswer, runAnswer } from "./answer-control";
export const sessionKey = (me: string, id: string) => "director:voice:" + me + ":" + id;
async function setup(tx: Tx, me: string, cmd: Extract<Command, { op: "project" | "new" | "auto" }>, id: string) {
  const projects = await allowed(tx, me);
  if (cmd.op === "new") {
    access(me, cmd.projectId, projects, true);
    await tx
      .insert(chat)
      .values({ id: cmd.id, name: "Новая беседа", createdBy: me, projectId: cmd.projectId })
      .onConflictDoNothing();
    return { chatId: cmd.id };
  }
  if (cmd.op === "auto") {
    await tx
      .insert(prefs)
      .values({ createdBy: me, automatic: cmd.enabled })
      .onConflictDoUpdate({ target: prefs.createdBy, set: { automatic: cmd.enabled } });
    return {};
  }
  const { id: existing, ...data } = cmd.value;
  if(directorOnly()) check(!data.clientId && !data.dealId, "В кабинете доступны только связи с задачами.");
  if (existing) check(projects.some((p) => p.id === existing && p.createdBy === me));
  const members = Object.keys(data.members);
  check(members.length <= 100 && !members.includes(me));
  const people = await tx.select().from(user).where(inArray(user.id, members));
  check(
    people.length === members.length && people.every((p) => p.role === "admin" && !p.banned),
    "Доступ к кабинету есть только у руководителей.",
  );
  if (data.dealId) {
    const [d] = await tx
      .select()
      .from(deal)
      .where(and(eq(deal.id, data.dealId), isNull(deal.deletedAt)));
    check(d && (!data.clientId || d.clientId === data.clientId));
    data.clientId = d.clientId;
  }
  if (data.clientId)
    check(
      (
        await tx
          .select()
          .from(client)
          .where(and(eq(client.id, data.clientId), isNull(client.deletedAt)))
      ).length,
    );
  if (existing)
    await tx
      .update(project)
      .set(data)
      .where(and(eq(project.id, existing), eq(project.createdBy, me)));
  else
    await tx
      .insert(project)
      .values({ ...data, createdBy: me, id })
      .onConflictDoNothing();
  return { projectId: existing || id };
}
type RequestKey = Pick<RequestData, "chatId" | "requestId" | "revision">;
async function locked(tx: Tx, me: string, input: RequestKey & { cmd: Pick<Command, "op"> }, cancelling = false) {
  await admin(tx, me, true);
  const [row] = await tx
    .select()
    .from(chat)
    .where(and(eq(chat.id, input.chatId!), eq(chat.createdBy, me), isNull(chat.deletedAt)))
    .for("update");
  check(row);
  const projects = await allowed(tx, me, true);
  access(me, row.projectId, projects);
  const [prior] = await tx
    .select()
    .from(turn)
    .where(and(eq(turn.createdBy, me), eq(turn.requestId, input.requestId)));
  if (prior) check(prior.chatId === row.id && prior.op === input.cmd.op);
  if (prior?.deletedAt && !prior.finished) {
    check(cancelling, "Запрос остановлен.");
    return { row, projects, prior };
  }
  if (!prior?.finished)
    check(row.revision === input.revision, "Версия изменилась на другом устройстве. Обновите разбор.");
  return { row, projects, prior };
}

// Take the same locks as finalization. Either the result is already committed
// (including its actions), or this operation prevents every later write for
// this request ID, even when Stop reached the server before the original POST.
export async function cancelAnswer(me: string, input: Required<RequestKey>) {
  const { chatId, requestId, revision } = input;
  const cancelled = await db.transaction(async tx => {
    const { prior } = await locked(tx, me, { ...input, cmd: { op: "say" } }, true);
    if (prior) {
      check(prior.revision === revision);
      if (prior.finished) return false;
      if (!prior.deletedAt)
        await tx.update(turn).set({ deletedAt: new Date() }).where(eq(turn.id, prior.id));
    } else {
      await tx.insert(turn).values({ createdBy: me, chatId, requestId, revision, op: "say", deletedAt: new Date() });
    }
    return true;
  });
  if (!cancelled) return { cancelled: false, view: await state(me, { chatId }) };
  abortAnswer(me, chatId, requestId);
  return { cancelled: true };
}
type DraftAck = Pick<View, "chatId" | "revision" | "input"> & { draft: true };

// Drafts change only the input. Save the operation and its revision atomically,
// without loading every task, conversation and document between keystrokes.
async function saveDraft(me: string, input: RequestData, text: string, compact: boolean): Promise<DraftAck> {
  return db.transaction<DraftAck>(async (tx) => {
    const { row, projects, prior } = await locked(tx, me, input);
    if (prior) check(prior.query === text);
    if (prior?.finished) {
      // A compact acknowledgement must never advance a stale client's revision
      // past an intervening operation whose results it hasn't seen.
      if (compact) check(row.revision === prior.revision + 1, "Версия изменилась на другом устройстве. Обновите разбор.");
      return { draft: true, chatId: row.id, revision: row.revision, input: row.input };
    }
    check(row.items.length <= 200, "Сначала сохраните часть разбора.");
    if (prior) {
      // Resume an unfinished operation created before atomic draft saves.
      await tx.update(turn).set({ finished: true }).where(eq(turn.id, prior.id));
    } else {
      await tx.insert(turn).values({
        createdBy: me, chatId: row.id, requestId: input.requestId, op: "draft",
        query: text, revision: row.revision, finished: true,
      });
    }
    const revision = row.revision + 1;
    const topic = projects.some((p) => p.id === row.topic) ? row.topic : null;
    await tx.update(chat).set({ input: text, revision, topic }).where(eq(chat.id, row.id));
    return { draft: true, chatId: row.id, revision, input: text };
  });
}

export function handle(actor: Actor, input: RequestData): Promise<View>;
export function handle(actor: Actor, input: RequestData, compactDraft: boolean): Promise<View | DraftAck>;
export async function handle(actor: Actor, input: RequestData, compactDraft = false): Promise<View | DraftAck> {
  if (input.cmd.op === "say" && input.chatId)
    return runAnswer(actor.id, input.chatId, input.requestId, signal => perform(actor, input, compactDraft, signal));
  return perform(actor, input, compactDraft);
}
async function perform(actor: Actor, input: RequestData, compactDraft: boolean, signal?: AbortSignal): Promise<View | DraftAck> {
  const me = actor.id,
    { cmd, requestId } = input;
  if (cmd.op === "open") return state(me, cmd);
  if (cmd.op === "new" || cmd.op === "project" || cmd.op === "auto") {
    const target = await db.transaction(async (tx) => {
      await admin(tx, me, true);
      return setup(tx, me, cmd, requestId);
    });
    return state(me, cmd.op === "auto" ? { chatId: input.chatId } : target);
  }
  check(input.chatId);
  if (cmd.op === "draft") {
    const saved = await saveDraft(me, input, cmd.text, compactDraft);
    return compactDraft ? saved : state(me, { chatId: saved.chatId });
  }
  if (cmd.op === "confirm" && cmd.voice) {
    check(
      cmd.session &&
        cmd.phrase &&
        voiceConfirm.test(cmd.phrase.trim()) &&
        (await redis().get(sessionKey(me, cmd.session))) === input.chatId,
      "Подтвердите кнопкой в открытой беседе.",
    );
  }
  // Commit the source before inference. No provider gets a database transaction or tool handle.
  const prepared = await db.transaction(async (tx) => {
    const { row, projects, prior } = await locked(tx, me, input);
    if (prior && cmd.op === "say") check(prior.query === cmd.text);
    if (prior && cmd.op === "confirm")
      check(prior.selected.length === cmd.ids.length && new Set(cmd.ids).size === cmd.ids.length &&
        cmd.ids.every(id => prior.selected.includes(id)), "Состав подтверждения изменился. Обновите разбор.");
    if (prior?.finished) return null;
    const query =
      cmd.op === "say"
        ? cmd.text
        : cmd.op === "confirm"
          ? cmd.phrase || "Подтверждаю выбранные пункты"
          : cmd.op === "memory"
            ? cmd.title || "Забыть запись"
            : "";
    if (prior) check(prior.query === query);
    const t =
      prior ??
      (
        await tx
          .insert(turn)
          .values({ createdBy: me, chatId: row.id, op: cmd.op, query, requestId, revision: row.revision,
            ...(cmd.op === "confirm" ? { selected: cmd.ids } : {}) })
          .returning()
      )[0];
    if (cmd.op !== "say") return { t };
    const finishHere = async (answer: string, sources: Source[] = []) => {
      await tx.update(chat).set({
        name: row.name === "Новая беседа" ? cmd.text.trim().slice(0, 55) : row.name,
        input: cmd.voice ? row.input : "", revision: row.revision + 1,
      }).where(eq(chat.id, row.id));
      await tx.update(turn).set({ answer, sources, spoken: answer.slice(0, 250), finished: true }).where(eq(turn.id, t.id));
      return null;
    };
    if (!cmd.document) {
      const refs: Source[] = [];
      const fast = quickReply(cmd.text, { me, projects, projectId: row.projectId }, t.createdAt, refs);
      if (fast) return finishHere(fast, refs);
    }
    // Only the user's own explicit request can create a project. No model or
    // document text is involved. locked() serializes requests by this owner.
    const intent = !cmd.document && projectIntent(cmd.text);
    if (intent) {
      const existing = projectForName(projects, intent.name, me);
      let projectId = existing?.id;
      let answer: string;
      if (existing) {
        answer = existing.archived
          ? `Проект «${existing.name}» уже есть в архиве. Откройте его, чтобы проверить настройки.`
          : `Проект «${existing.name}» уже существует. Можно продолжить в нём.`;
      } else if (!intent.name) {
        answer = "Укажите название проекта от 1 до 100 символов. Например, «Создай проект Тестовый».";
      } else if (cmd.voice || cmd.dictated || cmd.agent === "editor") {
        answer = `Распознал название «${intent.name}». Проверьте его и подтвердите создание проекта.`;
      } else {
        projectId = crypto.randomUUID();
        const value = projectInput.parse({
          name: intent.name, goal: "", aliases: [], members: {}, archived: false, clientId: null, dealId: null,
        });
        await setup(tx, me, { op: "project", value }, projectId);
        answer = `Проект «${intent.name}» создан. Откройте его, чтобы добавить задачи и материалы.`;
      }
      if (projectId) {
        await tx.insert(receipt).values({
          createdBy: me, itemId: crypto.randomUUID(), turnId: t.id, sourceId: t.id, projectId, action: "project",
        });
      }
      return finishHere(answer);
    }
    const c = await context(tx, me, projects, row.projectId, row.topic);
    if (cmd.document) {
      c.document = c.records.find(
        (m) => m.id === cmd.document && m.status === "confirmed" && m.projectId === row.projectId,
      );
      check(c.document);
    }
    const current = row.items
      .filter((i) => !i.projectId || projects.some((p) => p.id === i.projectId))
      .filter((i) => !i.dependencies || i.dependencies.every((s) => live(s, c)));
    const plan = parse(query, c, current, row.counter, t.id, t.createdAt, cmd.agent);
    const [last] = !plan.questions.length ? [] : await tx
      .select({ query: turn.query, answer: turn.answer, sources: turn.sources })
      .from(turn)
      .where(and(eq(turn.chatId, row.id), eq(turn.finished, true), inArray(turn.op, ["say"]), isNull(turn.deletedAt)))
      .orderBy(desc(turn.createdAt))
      .limit(1);
    const prev =
      last?.sources.every((s) => live(s, c)) &&
      (!row.projectId || !agendaRequest(last.query))
        ? last
        : undefined;
    // Reanalysing a submitted thought must respect completed items even after a manual edit.
    const committed = !plan.items.some(i => i.source === t.id) ? [] : await tx
      .select({ id: receipt.itemId, snapshot: turn.snapshot })
      .from(receipt)
      .innerJoin(turn, eq(receipt.sourceId, turn.id))
      .where(and(eq(turn.chatId, row.id), eq(turn.query, query), isNull(turn.deletedAt), isNull(receipt.deletedAt)));
    const already = new Set(committed.map((r) => r.snapshot.find((item) => item.id === r.id)?.quote).filter(Boolean));
    const remaining = plan.items.filter((i) => i.source !== t.id || !already.has(i.quote));
    if (remaining.length !== plan.items.length) {
      plan.changes.push("Уже сохранённые пункты пропустил.");
      plan.items = remaining;
    }
    const dayQuery = !c.document && plan.questions.find(agendaRequest);
    let daily = "";
    if (dayQuery) {
      const offset = /послезавтра/i.test(dayQuery) ? 2 : /завтра/i.test(dayQuery) ? 1 : 0;
      const today = addDays(dayKey(t.createdAt),offset),
        start = dayStart(today),
        end = dayEnd(today);
      const meetings = directorOnly() || c.projectId ? [] : await tx
        .select()
        .from(calendarEvent)
        .where(
          and(
            lt(calendarEvent.startAt, end),
            gte(calendarEvent.endAt, start),
            sql`(${me} = any(${calendarEvent.attendeeIds}) or ${calendarEvent.createdBy} = ${me})`,
          ),
        )
        .orderBy(calendarEvent.startAt);
      const finished = c.projectId || offset ? [] : await tx
        .select({ title: task.title })
        .from(task)
        .where(
          and(
            eq(task.assigneeId, me),
            eq(task.status, "done"),
            gte(task.completedAt, start),
            lt(task.completedAt, end),
          ),
        );
      const tasks = c.tasks.filter(
        (item) => (!c.projectId || item.projectId === c.projectId) && item.assignee === me && item.status === "open" &&
          item.date && (offset ? item.date === today : item.date <= today),
      ).sort((a,b)=>a.date.localeCompare(b.date) || (a.time||"24:00").localeCompare(b.time||"24:00"));
      const meetingsOnly = /встречи/i.test(dayQuery);
      if ((directorOnly() || c.projectId) && meetingsOnly)
        daily = "В этом чате доступны задачи. Встречи можно посмотреть в календаре CRM.";
      else if (offset) {
        const lines = [(offset === 1 ? "Завтра, " : "Послезавтра, ") + dayTitle(today,{day:"numeric",month:"long"})];
        if (!meetingsOnly) {
          lines.push(tasks.length ? "Мои задачи · " + tasks.length : "Открытых задач на этот день нет.");
          for (const a of tasks.slice(0,12)) lines.push((a.time || "Без времени") + " — " + a.title);
          if (tasks.length > 12) lines.push("Остальные задачи доступны в разделе «Задачи».");
        }
        if (meetings.length || meetingsOnly) {
          lines.push(meetings.length ? "Встречи · " + meetings.length : "Встреч на этот день нет.");
          for (const e of meetings.slice(0,12)) lines.push((e.allDay ? "Весь день" : hm(e.startAt)) + " — " + e.title);
        }
        daily = lines.join("\n");
      }
      else if (c.projectId && /итоги дня/i.test(dayQuery))
        daily = "К концу дня в проекте осталось задач со сроком до конца сегодняшнего дня — " + tasks.length + ".";
      else daily = dayAnswer(/^какой план/i.test(dayQuery) ? "План на сегодня" : dayQuery, {
        today,
        tasks: tasks.map((a) => ({ ...a, high: false, delegated: !!a.reviewer })),
        finished: finished.map((t) => t.title),
        meetings: meetings.map((e) => ({
          id: e.id,
          title: e.title,
          time: e.allDay ? "Весь день" : hm(e.startAt),
          end: hm(e.endAt),
          allDay: e.allDay,
        })),
      }).text;
    }
    return { t, c, plan, prev, daily };
  });
  if (!prepared) return state(me, { chatId: input.chatId });
  signal?.throwIfAborted();
  const { t } = prepared;
  let response = "",
    spoken = "",
    sources: Source[] = [];
  const { plan, c: initial, prev, daily } = prepared;
  if (plan && initial && cmd.op === "say") {
    const fresh = plan.items.filter((i) => i.source === t.id);
    if (daily) response = daily;
    else if (plan.questions.length && /^сохрани (?:сравнение|ответ|результат)/i.test(cmd.text) &&
      !specialistRequest(cmd.text, cmd.agent ?? "assistant")) {
      const mine = initial.tasks.filter((x) => x.projectId === initial.projectId && x.assignee === me && !x.personal);
      const matching = mine.filter((x) => /смет|сравн/i.test(x.title));
      const target = (matching.length === 1 ? matching : mine.length === 1 ? mine : [])[0];
      if (
        prev &&
        prev.sources.every((s) => s.projectId === initial.projectId) &&
        (!/прикрепи/i.test(cmd.text) || target)
      ) {
        plan.items.push({
          id: crypto.randomUUID(),
          source: t.id,
          n: ++plan.counter,
          kind: "work",
          title: prev.answer,
          quote: cmd.text,
          projectId: initial.projectId,
          personal: false,
          assignee: me,
          date: "",
          time: "",
          reason: target && /прикрепи/i.test(cmd.text) ? "К задаче «" + target.title + "»" : "Из последнего ответа",
          target: /прикрепи/i.test(cmd.text) ? target?.id : undefined,
          dependencies: prev.sources,
          missing: [],
          direct: false,
        });
      } else response = "Выберите задачу под нужным ответом и нажмите «В материалы».";
    } else if (plan.questions.length) {
      const result = await reply(plan.questions.join(" "), initial, prev, t.createdAt, signal, cmd.agent);
      response = result.answer;
      sources = result.sources;
    } else if (fresh.some(canRefine) && cmd.text.length < 5000) {
      const suggestion = await model(cmd.text, "", initial, fresh, undefined, signal);
      const revised = refine(fresh, suggestion, initial);
      plan.items = plan.items.map((i) => revised.find((n) => n.id === i.id) ?? i);
    }
  }
  signal?.throwIfAborted();
  const notices: string[] = [];
  let extractId = "";
  await db.transaction(async (tx) => {
    const { row, projects, prior } = await locked(tx, me, input);
    if (prior?.finished) return;
    const projectId = row.projectId,
      base = { createdBy: me, projectId, sourceId: t.id };
    const c = await context(tx, me, projects, projectId, row.topic, "check");
    check(
      sources.every((s) => live(s, c)),
      "Источники изменились. Повторите запрос.",
    );
    let items = row.items,
      counter = row.counter,
      topic = c.topic,
      draft = row.input,
      name = row.name;
    let selected: string[] = [];
    const own = (id: string) => {
      const i = items.find((a) => a.id === id);
      check(i);
      access(me, i.projectId, projects);
      return i;
    };
    const add = (line: string) => {
      response = [response, line].filter(Boolean).join("\n");
    };
    const apply = async (ids: string[], automatic = false) => {
      selected = ids;
      const result = await batch(tx, actor, c, items, ids, t.id, automatic);
      notices.push(...result.notices);
      items = result.items;
      add(result.answer);
      spoken =
        "Сохранено пунктов — " +
        result.done.length +
        ". " +
        (items.length ? "В разборе осталось " + items.length + "." : "");
    };
    switch (cmd.op) {
      case "say": {
        check(plan);
        check(
          plan.items.length <= 200,
          "Слишком много пунктов. Сохраните часть черновиков. Исходный текст остаётся в поле.",
        );
        items = plan.items.map((i) => validate(i, c));
        counter = plan.counter;
        topic = plan.topic;
        if (!cmd.voice) draft = "";
        if (name === "Новая беседа") name = cmd.text.slice(0, 55);
        const fresh = items.filter((i) => i.source === t.id);
        const [settings] = await tx.select().from(prefs).where(eq(prefs.createdBy, me));
        const immediate = settings?.automatic && !cmd.dictated && cmd.agent !== "coordinator" && !plan.questions.length && !plan.changes.length &&
          automaticTask(cmd, fresh, c);
        if (immediate) await apply([immediate], true);
        const dialog = !immediate && (fresh.length || plan.changes.length) && taskDialog(items, row.items, c);
        if (plan.changes.length && (!dialog || !dialog.conversational)) add(plan.changes.join("\n"));
        if (dialog) {
          add(dialog.conversational ? dialog.text : "Подготовил разбор. " + counts(items) + ". " + dialog.text);
          spoken = dialog.spoken;
        } else if (fresh.length && items.length) {
          const people = [
            ...new Set(
              items
                .filter((i) => i.kind === "task" && i.assignee && i.assignee !== me)
                .map((i) => c.people.find((p) => p.id === i.assignee)?.name),
            ),
          ].filter(Boolean);
          const message =
            "Подготовил разбор. " +
            counts(items) +
            ". " +
            (items.some((i) => i.missing.length)
              ? "Проверьте уточнения."
              : "Сохранить выбранные пункты" +
                (people.length ? " и отправить поручение в Рюрике (" + people.join(", ") + ")" : "") +
                "?");
          add(message);
          spoken = spoken + message;
        }
        if (/^создай только/i.test(cmd.text)) selected = selectedNumbers(cmd.text, items);
        if (!response) add("Новых действий нет. Записи в CRM не менялись.");
        break;
      }
      case "edit": {
        const i = own(cmd.id);
        check(!["work", "forget", "replace"].includes(i.kind));
        if (cmd.patch.projectId) access(me, cmd.patch.projectId, projects, true);
        const updated = amend(i, cmd.patch, c);
        if (updated.projectId !== i.projectId)
          updated.reason =
            "Смена проекта при подтверждении · " +
            (projects.find((p) => p.id === i.projectId)?.name || "Общие") +
            " → " +
            (projects.find((p) => p.id === updated.projectId)?.name || "Общие");
        items = items.map((x) => (x.id === cmd.id ? updated : x));
        break;
      }
      case "split": {
        const i = own(cmd.id);
        check(["task", "note", "idea"].includes(i.kind));
        items = items.filter((x) => x !== i);
        for (const title of cmd.parts)
          items.push(amend({ ...i, id: crypto.randomUUID(), n: ++counter }, { title, kind: "task" }, c));
        break;
      }
      case "merge": {
        const group = cmd.ids.map(own),
          first = group[0];
        check(
          group.every(
            (i) =>
              i.projectId === first.projectId &&
              i.personal === first.personal &&
              ["note", "idea", "task"].includes(i.kind),
          ),
          "Объедините пункты одного проекта.",
        );
        items = items.filter((i) => !cmd.ids.includes(i.id));
        items.push(
          amend(
            { ...first, quote: group.map((i) => i.quote).join("\n") },
            { title: group.map((i) => i.title).join(". ") },
            c,
          ),
        );
        break;
      }
      case "dismiss":
        items = items.filter((i) => !cmd.ids.includes(i.id));
        break;
      case "confirm":
        await apply(cmd.ids);
        break;
      case "clear":
        await tx.update(turn).set({ deletedAt: new Date() }).where(eq(turn.chatId, row.id));
        items = [];
        topic = null;
        draft = "";
        name = "Новая беседа";
        break;
      case "memory":
        await changeMemory(tx, c, cmd.id, cmd.title, t.id);
        add(cmd.title ? "Запись заменена." : "Запись удалена из памяти.");
        break;
      case "material": {
        if(directorOnly())check(!cmd.document,"Доступны только собственные материалы проекта.");
        access(me, projectId, projects, true);
        let version = 1,
          title = cmd.title;
        if (cmd.document) {
          const [d] = await tx
            .select()
            .from(document)
            .where(and(eq(document.id, cmd.document), isNull(document.deletedAt)));
          check(d);
          version = d.version;
          title = d.title;
        }
        check(cmd.document || cmd.link || cmd.body?.trim());
        if (cmd.task) check(c.tasks.some((v) => v.id === cmd.task && v.projectId === projectId && !v.personal));
        await tx.insert(rec).values({
          ...base,
          kind: cmd.link ? "bookmark" : cmd.document ? "document" : "text",
          title,
          body: cmd.body || "",
          link: cmd.link,
          folder: cmd.folder,
          documentId: cmd.document,
          taskId: cmd.task,
          version,
        });
        add("Добавил материал «" + title + "».");
        break;
      }
      case "taskDraft": {
        // A selected sentence is data, never another instruction for the parser.
        // Check the source in the same conversation and keep its access dependencies.
        const [old] = await tx.select({ query: turn.query, answer: turn.answer, sources: turn.sources })
          .from(turn).where(and(eq(turn.id, cmd.id), eq(turn.chatId, row.id), eq(turn.createdBy, me),
            eq(turn.op, "say"), eq(turn.finished, true), isNull(turn.deletedAt)));
        check(old?.answer.trim(), "Ответ больше недоступен.");
        access(me, projectId, projects, true);
        check(!projectId || !agendaRequest(old.query), "Личную сводку нельзя переносить в проект.");
        check(old.sources.every(s => s.projectId === projectId && live(s, c)),
          "Проверьте источник и выберите беседу нужного проекта.");
        check(c.people.some(p => p.id === cmd.assignee), "Выберите доступного исполнителя.");
        check(!items.some(i => i.kind === "task" && i.title === cmd.title && i.assignee === cmd.assignee &&
          i.projectId === projectId && !i.personal), "Такое поручение уже есть в разборе.");
        sources = old.sources;
        const card = validate({
          kind: "task", id: crypto.randomUUID(), n: ++counter, source: t.id, quote: cmd.title,
          title: cmd.title, date: cmd.date, time: cmd.time, assignee: cmd.assignee, projectId,
          personal: false, manual: true, direct: false, missing: [], dependencies: sources, reason: "Из ответа в беседе",
        }, c);
        items = [...items, card];
        add("Подготовил разбор. Проверьте задачу из ответа перед сохранением.");
        break;
      }
      case "save": {
        const [old] = await tx
          .select()
          .from(turn)
          .where(and(eq(turn.id, cmd.id), eq(turn.chatId, row.id), isNull(turn.deletedAt)));
        check(old);
        check(
          !projectId || !agendaRequest(old.query),
          "Личную сводку нельзя переносить в проект.",
        );
        await saveWork(tx, c, old.id, old.answer, old.sources, cmd.task);
        add("Результат сохранён в материалах" + (cmd.task ? " и связан с задачей." : "."));
        break;
      }
      case "remove":
      case "extract": {
        const m = c.records.find((m) => m.id === cmd.id && materialKinds.includes(m.kind));
        check(m);
        access(me, m.projectId, projects, true);
        if (cmd.op === "extract") {
          check(m.file && m.status !== "replaced");
          extractId = m.id;
          await tx.update(rec).set({ status: "pending" }).where(eq(rec.id, m.id));
        } else {
          await tx.update(rec).set({ deletedAt: new Date() }).where(eq(rec.id, m.id));
          add("Материал убран. Документы CRM сохранены.");
        }
        break;
      }
      case "retry":
      case "undo": {
        const [r] = await tx
          .select()
          .from(receipt)
          .where(and(eq(receipt.id, cmd.id), eq(receipt.createdBy, me), isNull(receipt.deletedAt)))
          .for("update");
        check(r && r.taskId);
        access(me, r.projectId, projects, true);
        if (cmd.op === "retry") {
          check(r.notice === "failed" || r.notice === "queued");
          notices.push(r.id);
          break;
        }
        check(r.automatic && !r.recipient);
        const [ownTask] = await tx
          .select()
          .from(task)
          .where(and(eq(task.id, r.taskId), eq(task.createdBy, me), eq(task.assigneeId, me), eq(task.status, "open")))
          .for("update");
        check(ownTask && +ownTask.updatedAt <= +r.createdAt + 1000, "Задача уже изменилась. Откройте её в CRM.");
        await tx.delete(task).where(eq(task.id, r.taskId));
        await tx.update(receipt).set({ deletedAt: new Date() }).where(eq(receipt.id, r.id));
        add("Автосоздание отменено.");
        break;
      }
    }
    check(items.length <= 200, "Сначала сохраните часть разбора.");
    await tx
      .update(chat)
      .set({ items, topic, counter, name, input: draft, revision: row.revision + 1 })
      .where(eq(chat.id, row.id));
    await tx
      .update(turn)
      .set({
        answer: response,
        spoken: spoken || response.split("\nПозиция · ")[0].slice(0, 220),
        sources,
        snapshot:
          cmd.op === "say" && plan ? plan.items : cmd.op === "confirm" ? row.items : items,
        selected,
        finished: true,
      })
      .where(eq(turn.id, t.id));
  });
  for (const id of notices) await deliver(id, actor);
  if (extractId) await queueExtract(extractId);
  return state(me, { chatId: input.chatId });
}
