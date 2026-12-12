/** Moscow calendar days for the leader app (pure; used on the server and in the browser). */
const TZ = "Europe/Moscow";

export const dayKey = (d: Date | string) => new Intl.DateTimeFormat("sv-SE", { timeZone: TZ }).format(new Date(d));

export function addDays(key: string, n: number) {
  const d = new Date(`${key}T12:00:00+03:00`);
  d.setUTCDate(d.getUTCDate() + n);
  return dayKey(d);
}

/** Start and end of a Moscow day as instants. */
export const dayStart = (key: string) => new Date(`${key}T00:00:00+03:00`);
export const dayEnd = (key: string) => new Date(`${addDays(key, 1)}T00:00:00+03:00`);

/** Monday of the week that holds `key`. */
export function weekStart(key: string) {
  const wd = new Date(`${key}T12:00:00+03:00`).getUTCDay();
  return addDays(key, -((wd + 6) % 7));
}

export const hm = (d: Date | string) => new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(d));

export const dayTitle = (key: string, opts: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long" }) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: TZ, ...opts }).format(new Date(`${key}T12:00:00+03:00`));

/** Which bucket a due date falls in, for task lists. */
export function dueBucket(dueAt: string | Date | null, today: string, hasTime = false, now = new Date()): "overdue" | "today" | "tomorrow" | "later" | "none" {
  if (!dueAt) return "none";
  const k = dayKey(dueAt);
  if (k < today || (k === today && hasTime && new Date(dueAt) < now)) return "overdue";
  if (k === today) return "today";
  if (k === addDays(today, 1)) return "tomorrow";
  return "later";
}

/** «сегодня 15:00», «завтра», «12 дек.», «просрочено 3 дн.». */
export function dueLabel(dueAt: string | Date | null, hasTime: boolean, today: string) {
  if (!dueAt) return { text: "без срока", overdue: false };
  const k = dayKey(dueAt);
  const t = hasTime ? ` ${hm(dueAt)}` : "";
  if (k < today) {
    const days = Math.round((+new Date(`${today}T12:00:00Z`) - +new Date(`${k}T12:00:00Z`)) / 86_400_000);
    return { text: `просрочено ${days} дн.`, overdue: true };
  }
  if (k === today) return { text: `сегодня${t}`, overdue: hasTime && new Date(dueAt) < new Date() };
  if (k === addDays(today, 1)) return { text: `завтра${t}`, overdue: false };
  return { text: dayTitle(k, { day: "numeric", month: "short" }) + t, overdue: false };
}
