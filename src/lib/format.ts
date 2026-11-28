import { differenceInCalendarDays, format, formatDistanceToNowStrict, isToday, isTomorrow, isYesterday } from "date-fns";
import { ru } from "date-fns/locale";
import { TZDate } from "@date-fns/tz";

const TZ = "Europe/Moscow";
const msk = (d: Date | string) => new TZDate(new Date(d), TZ);

export function formatDateTime(d: Date | string) {
  return format(msk(d), "d MMM yyyy, HH:mm", { locale: ru });
}
export function formatDate(d: Date | string) {
  return format(msk(d), "d MMM yyyy", { locale: ru });
}
export function formatAgo(d: Date | string) {
  return formatDistanceToNowStrict(new Date(d), { locale: ru, addSuffix: true });
}
/** «Сегодня 15:00», «Завтра», «Вчера», «12 дек» — with overdue flag. */
export function formatDue(d: Date | string, hasTime: boolean) {
  const m = msk(d);
  const now = new TZDate(new Date(), TZ);
  const time = hasTime ? ` ${format(m, "HH:mm")}` : "";
  let label: string;
  if (isToday(m)) label = `Сегодня${time}`;
  else if (isTomorrow(m)) label = `Завтра${time}`;
  else if (isYesterday(m)) label = `Вчера${time}`;
  else label = format(m, m.getFullYear() === now.getFullYear() ? "d MMM" : "d MMM yyyy", { locale: ru }) + time;
  const overdue = hasTime ? new Date(d).getTime() < Date.now() : differenceInCalendarDays(m, now) < 0;
  return { label, overdue, today: isToday(m) };
}
/** Values for <input type=date/time> in Moscow time. */
export function toDateInput(d: Date | string | null | undefined) {
  return d ? format(msk(d), "yyyy-MM-dd") : "";
}
export function toTimeInput(d: Date | string | null | undefined) {
  return d ? format(msk(d), "HH:mm") : "";
}
