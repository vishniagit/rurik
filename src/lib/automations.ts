import { z } from "zod";
import type { AutomationAction, AutomationTrigger } from "@/db/schema";

export const TRIGGER_LABELS: Record<AutomationTrigger["type"], string> = {
  "deal.stage_changed": "Сделка перешла на этап",
  "client.created": "Появился новый клиент",
  "mail.received": "Пришло письмо от клиента",
  "mail.no_reply": "Письмо клиента без ответа N дней",
  "deal.idle": "Сделка без движения N дней",
  "task.overdue": "Задача просрочена",
  "invoice.overdue": "Счёт просрочен на N дней",
};
export const ACTION_LABELS: Record<AutomationAction["type"], string> = {
  create_task: "Создать задачу", notify: "Уведомить", send_email: "Отправить письмо клиенту", set_stage: "Перевести сделку на этап",
  assign_owner: "Назначить ответственного", add_note: "Добавить заметку",
};

const id = z.string().min(1).max(64);
export const triggerSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("deal.stage_changed"), stageId: id.nullable().optional(), stageKind: z.enum(["open", "won", "lost"]).nullable().optional() }),
  z.object({ type: z.literal("client.created") }),
  z.object({ type: z.literal("mail.received") }),
  z.object({ type: z.literal("mail.no_reply"), days: z.number().int().min(1).max(60) }),
  z.object({ type: z.literal("deal.idle"), days: z.number().int().min(1).max(365) }),
  z.object({ type: z.literal("task.overdue") }),
  z.object({ type: z.literal("invoice.overdue"), days: z.number().int().min(0).max(365) }),
]);
const text = z.string().trim().min(1, "Заполните текст").max(500);
export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("create_task"), title: text, dueInDays: z.number().int().min(0).max(365), assignee: id, priority: z.enum(["low", "normal", "high"]).optional() }),
  z.object({ type: z.literal("notify"), text, to: id }),
  z.object({ type: z.literal("send_email"), templateId: id, accountId: z.string().uuid("Выберите ящик") }),
  z.object({ type: z.literal("set_stage"), stageId: z.string().uuid("Выберите этап") }),
  z.object({ type: z.literal("assign_owner"), userId: id }),
  z.object({ type: z.literal("add_note"), text }),
]);
export const ruleSchema = z.object({
  name: z.string().trim().min(1, "Назовите правило").max(120), enabled: z.boolean(),
  trigger: triggerSchema, actions: z.array(actionSchema).min(1, "Добавьте хотя бы одно действие").max(6),
});
export type RuleInput = z.infer<typeof ruleSchema>;

export const PRESETS: { key: string; rule: RuleInput; hint: string }[] = [
  {
    key: "won-docs", hint: "Чтобы после победы не забыть про счёт, акт и договор",
    rule: { name: "Сделка выиграна → закрывающие документы", enabled: true, trigger: { type: "deal.stage_changed", stageKind: "won" },
      actions: [{ type: "create_task", title: "Выставить закрывающие документы по сделке «{сделка}»", dueInDays: 1, assignee: "owner", priority: "high" }] },
  },
  {
    key: "new-client", hint: "Каждый новый клиент получает первое касание",
    rule: { name: "Новый клиент → знакомство", enabled: true, trigger: { type: "client.created" },
      actions: [{ type: "create_task", title: "Познакомиться с «{клиент}» и уточнить потребности", dueInDays: 1, assignee: "owner" }] },
  },
  {
    key: "no-reply", hint: "Клиент написал, а ему сутки никто не ответил",
    rule: { name: "Письмо без ответа сутки → напомнить", enabled: true, trigger: { type: "mail.no_reply", days: 1 },
      actions: [{ type: "notify", text: "«{клиент}» ждёт ответа на письмо уже {дней} дн.", to: "owner" }] },
  },
  {
    key: "idle-deal", hint: "Сделки не «засыпают» в воронке",
    rule: { name: "Сделка без движения 14 дней → напомнить о себе", enabled: true, trigger: { type: "deal.idle", days: 14 },
      actions: [{ type: "create_task", title: "Напомнить о себе: «{клиент}» — {сделка}", dueInDays: 0, assignee: "owner" }] },
  },
  {
    key: "overdue-invoice", hint: "Через 3 дня после срока — задача позвонить",
    rule: { name: "Счёт просрочен 3 дня → позвонить", enabled: true, trigger: { type: "invoice.overdue", days: 3 },
      actions: [
        { type: "create_task", title: "Напомнить об оплате счёта {счёт} ({сумма}) — «{клиент}»", dueInDays: 0, assignee: "owner", priority: "high" },
        { type: "notify", text: "Просрочен счёт {счёт} «{клиент}»: {сумма}, {дней} дн.", to: "admins" },
      ] },
  },
];
