"use client";

import { askText } from "@/lib/ask-text";
import { finishTaskWithResult, returnTaskWork, toggleTask, type CrmResult } from "@/server/crm-actions";

/**
 * «Выполнено» everywhere: an own task is simply done; a delegated one asks what was done and goes for review.
 * Null when the person cancelled.
 */
export async function finishTask(id: string, title: string): Promise<CrmResult | null> {
  const r = await toggleTask(id, true);
  if (!r.needResult) return r;
  const text = await askText({
    title: "Что сделано?", sub: title, label: "Итог", submit: "Отправить на проверку",
    placeholder: "Например: сверку отправил, клиент подтвердил суммы",
    hint: "Итог увидит тот, кто поручил: он примет работу или вернёт на доработку.",
  });
  return text === null ? null : finishTaskWithResult(id, text);
}

/** A deadline change that may need a reason (the assignee of a delegated task moves it later). */
export async function withPostponeReason(title: string, call: (reason?: string) => Promise<CrmResult>): Promise<CrmResult | null> {
  const r = await call();
  if (!r.needReason) return r;
  const reason = await askText({
    title: "Почему переносите срок?", sub: title, label: "Причина", submit: "Перенести",
    placeholder: "Например: клиент прислал документы только сегодня",
    hint: "Причину увидит тот, кто поручил задачу.",
  });
  return reason === null ? null : call(reason);
}

/** «Вернуть на доработку» with what to fix. */
export async function sendBack(id: string, title: string): Promise<CrmResult | null> {
  const note = await askText({ title: "Вернуть на доработку", sub: title, label: "Что доделать", submit: "Вернуть", placeholder: "Что не так и что сделать" });
  return note === null ? null : returnTaskWork(id, note);
}
