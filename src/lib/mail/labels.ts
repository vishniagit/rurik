export const LABEL_COLORS = {
  slate: { title: "Серый", chip: "bg-muted text-foreground", dot: "bg-slate-500" },
  blue: { title: "Синий", chip: "bg-blue-500/15 text-blue-900 dark:text-blue-100", dot: "bg-blue-500" },
  green: { title: "Зелёный", chip: "bg-emerald-500/15 text-emerald-900 dark:text-emerald-100", dot: "bg-emerald-500" },
  amber: { title: "Жёлтый", chip: "bg-amber-500/20 text-amber-950 dark:text-amber-100", dot: "bg-amber-500" },
  red: { title: "Красный", chip: "bg-red-500/15 text-red-900 dark:text-red-100", dot: "bg-red-500" },
  violet: { title: "Фиолетовый", chip: "bg-violet-500/15 text-violet-900 dark:text-violet-100", dot: "bg-violet-500" },
} as const;

export type LabelColor = keyof typeof LABEL_COLORS;
export type MailLabel = { id: string; name: string; color: string };
export const labelChip = (color: string) => (LABEL_COLORS[color as LabelColor] ?? LABEL_COLORS.slate).chip;
export const labelDot = (color: string) => (LABEL_COLORS[color as LabelColor] ?? LABEL_COLORS.slate).dot;

/** 9:00 Moscow time, `days` days from now (Moscow is UTC+3 all year). */
export function moscowMorning(days: number, now = new Date()) {
  const m = new Date(now.getTime() + 3 * 3_600_000);
  return new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), m.getUTCDate() + days, 6));
}

export function snoozePresets(now = new Date()) {
  const weekday = new Date(now.getTime() + 3 * 3_600_000).getUTCDay();
  return [
    { label: "Через 3 часа", at: new Date(now.getTime() + 3 * 3_600_000) },
    { label: "Завтра в 9:00", at: moscowMorning(1, now) },
    { label: "В понедельник в 9:00", at: moscowMorning((8 - weekday) % 7 || 7, now) },
    { label: "Через неделю", at: moscowMorning(7, now) },
  ];
}
