export const SEGMENTS = { internal: "Внутренние", external: "Внешние", unassigned: "Не распределены" } as const;
export type Segment = keyof typeof SEGMENTS;
export function parseSegment(v: unknown): Segment | undefined {
  return v === "internal" || v === "external" || v === "unassigned" ? v : undefined;
}

export const CLIENT_STATUSES = {
  cold: { label: "Холодный лид", tone: "muted" },
  lead: { label: "Потенциальный", tone: "info" },
  active: { label: "Активный", tone: "success" },
  paused: { label: "На паузе", tone: "warning" },
  archived: { label: "Архив", tone: "muted" },
} as const;
export type ClientStatus = keyof typeof CLIENT_STATUSES;

export const CLIENT_KINDS = { company: "Компания", person: "Частное лицо" } as const;

export const PRIORITIES = {
  high: { label: "Высокий", className: "text-destructive" },
  normal: { label: "Обычный", className: "text-muted-foreground" },
  low: { label: "Низкий", className: "text-muted-foreground/70" },
} as const;
export type Priority = keyof typeof PRIORITIES;

/** Stage colours: CSS colour expressions tuned for both themes. */
export const STAGE_COLORS = {
  slate: { label: "Серый", dot: "oklch(0.6 0.02 265)" },
  blue: { label: "Синий", dot: "oklch(0.6 0.15 240)" },
  violet: { label: "Фиолетовый", dot: "oklch(0.6 0.17 295)" },
  amber: { label: "Янтарный", dot: "oklch(0.75 0.15 70)" },
  emerald: { label: "Зелёный", dot: "oklch(0.65 0.14 160)" },
  rose: { label: "Красный", dot: "oklch(0.62 0.19 15)" },
  cyan: { label: "Бирюзовый", dot: "oklch(0.7 0.11 200)" },
} as const;
export type StageColor = keyof typeof STAGE_COLORS;

export const STAGE_KINDS = { open: "В работе", won: "Успех", lost: "Провал" } as const;

export const ACTIVITY_LABELS: Record<string, string> = {
  client_created: "Клиент создан",
  client_updated: "Карточка изменена",
  note_added: "Заметка",
  task_created: "Задача",
  task_done: "Задача выполнена",
  deal_created: "Сделка",
  deal_stage: "Этап сделки",
  contact_added: "Контакт",
  email_in: "Входящее письмо",
  email_out: "Исходящее письмо",
  document_added: "Документ",
  telegram: "Telegram",
  event: "Событие",
  consultation: "Консультация",
  contract_terms: "Договор",
  deal_items: "Позиции сделки",
  billing_status: "Финансы",
  billing_doc: "Финансы",
  invoice_paid: "Оплата",
  payment: "Оплата",
  registry_status: "Реестр",
  telegram_out: "Telegram",
  email: "Письмо",
  document: "Документ",
  note: "Заметка",
  task: "Задача",
  ai: "AI",
};

const rub = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 0 });
export function formatMoney(v: string | number | null | undefined, currency = "RUB") {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "string" ? Number(v) : v;
  if (currency === "RUB") return rub.format(n);
  return new Intl.NumberFormat("ru-RU", { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
}

export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
