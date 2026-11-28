import { z } from "zod";

/** What Claude returns for one inbox item. Kept free of min/max so it works with structured outputs. */
export const aiSuggestionSchema = z.object({
  summary: z.string().describe("1–2 предложения по-русски: суть сообщения и что от нас хотят"),
  category: z.enum(["request", "order", "invoice", "contract", "payment", "question", "complaint", "meeting", "info", "spam", "other"]),
  urgency: z.enum(["low", "normal", "high"]),
  client: z.object({
    match: z.enum(["existing", "new", "none"]).describe("existing — клиент из списка; new — новый клиент; none — к клиентам не относится"),
    clientId: z.string().nullable().describe("id из списка клиентов, только если match=existing"),
    confidence: z.number().describe("уверенность 0..1 в выборе клиента"),
    name: z.string().nullable(),
    inn: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
  }),
  contactPerson: z
    .object({ name: z.string(), position: z.string().nullable(), email: z.string().nullable(), phone: z.string().nullable() })
    .nullable(),
  actions: z
    .array(
      z.object({
        type: z.enum(["note", "task", "event", "deal"]),
        title: z.string(),
        details: z.string().nullable(),
        date: z.string().nullable().describe("YYYY-MM-DD (Москва), если есть срок или дата встречи"),
        time: z.string().nullable().describe("HH:MM (Москва), если известно время"),
        amount: z.number().nullable().describe("сумма сделки в рублях, если указана"),
      }),
    )
    .describe("до 5 конкретных действий; заметка — только с фактами, которые стоит сохранить"),
  replyDraft: z.string().nullable().describe("короткий вежливый черновик ответа, только для писем, где ответ нужен"),
});
export type AiSuggestion = z.infer<typeof aiSuggestionSchema>;

export const CATEGORY_LABELS: Record<AiSuggestion["category"], string> = {
  request: "Заявка", order: "Заказ", invoice: "Счёт", contract: "Договор", payment: "Оплата", question: "Вопрос",
  complaint: "Претензия", meeting: "Встреча", info: "Информация", spam: "Спам", other: "Другое",
};
export const ACTION_LABELS: Record<AiSuggestion["actions"][number]["type"], string> = {
  note: "Заметка", task: "Задача", event: "Событие", deal: "Сделка",
};
