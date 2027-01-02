"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, LoaderCircle, PencilLine } from "lucide-react";
import type { Command } from "@/lib/director/types";
import { AGENTS, type AgentMode } from "@/lib/director/agents";

type Operation = Command["op"];
const labels: Record<Operation, [string, string]> = {
  open: ["Загружаю беседу", "Данные обновлены"],
  project: ["Сохраняю проект", "Проект сохранён"],
  new: ["Открываю новый чат", "Новый чат открыт"],
  auto: ["Сохраняю настройку", "Настройка сохранена"],
  draft: ["Сохраняю черновик", "Черновик сохранён"],
  say: ["Жду ответ Рюрика", "Ответ получен"],
  confirm: ["Сохраняю выбранные пункты", "Изменения сохранены"],
  edit: ["Сохраняю изменения", "Изменения сохранены"],
  split: ["Разделяю пункт", "Разбор обновлён"],
  merge: ["Объединяю пункты", "Разбор обновлён"],
  dismiss: ["Убираю пункт", "Разбор обновлён"],
  memory: ["Обновляю память", "Память обновлена"],
  material: ["Добавляю материал", "Материал добавлен"],
  save: ["Сохраняю ответ", "Ответ в материалах"],
  taskDraft: ["Готовлю поручение", "Черновик готов"],
  undo: ["Отменяю создание задачи", "Создание отменено"],
  retry: ["Повторяю уведомление", "Статус уведомления обновлён"],
  remove: ["Убираю материал", "Материал убран"],
  extract: ["Запрашиваю обработку", "Запрос принят"],
  clear: ["Очищаю беседу", "Беседа очищена"],
};

// Keep the clock local. Long waits must not re-render the chat or trigger a
// screen-reader announcement every second.
function Elapsed({ immediate }: { immediate: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const timer = setInterval(() => setSeconds(Math.floor((performance.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return immediate || seconds >= 3 ? <span className="dh-elapsed" aria-hidden="true">{seconds} с</span> : null;
}

export function Activity({ pending, saved, savingDraft, projectCommand, stopping, stopped, agent = "assistant" }: {
  agent?: AgentMode;
  pending?: Operation;
  saved?: Operation;
  savingDraft?: boolean;
  projectCommand?: boolean;
  stopping?: boolean;
  stopped?: boolean;
}) {
  if (!pending && !saved && !stopped) return null;
  const action = pending && savingDraft ? "draft" : pending;
  const replying = pending === "say";
  return (
    <div className="dh-activity" data-state={pending ? "pending" : stopped ? "stopped" : "done"}
      data-action={replying ? "say" : action ?? saved} data-testid={replying ? "chat-progress" : undefined} role="status">
      {action ? <>
        {replying && !stopping ? (
          <span className="dh-wave" aria-hidden="true"><i /><i /><i /><i /><i /></span>
        ) : <LoaderCircle aria-hidden className="dh-spin" />}
        {stopping ? "Останавливаю запрос" : action === "say" && projectCommand ? "Проверяю проект" :
          action === "say" && agent === "coordinator" ? "Проверяю поручение" :
          action === "say" && agent !== "assistant" ? AGENTS[agent].label + " готовит ответ" : labels[action][0]}…
        <Elapsed key={pending} immediate={replying} />
      </> : stopped ? <>
        <PencilLine aria-hidden />
        Запрос остановлен
      </> : saved && <>
        <CheckCircle2 aria-hidden />
        {labels[saved][1]}
      </>}
    </div>
  );
}
