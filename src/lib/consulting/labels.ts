export const FORMAT_LABELS = { online: "Онлайн", office: "В офисе", phone: "По телефону", visit: "Выезд" } as const;
export const STATUS_LABELS = { planned: "Запланирована", done: "Проведена", cancelled: "Отменена", no_show: "Клиент не пришёл" } as const;
export const PACKAGE_STATUS_LABELS = { active: "Действует", used: "Израсходован", expired: "Истёк", cancelled: "Отменён" } as const;

/** «1 ч», «1 ч 30 мин», «45 мин». */
export function formatMinutes(min: number) {
  const sign = min < 0 ? "−" : "";
  const m = Math.abs(Math.round(min));
  const h = Math.floor(m / 60), rest = m % 60;
  return sign + ([h ? `${h} ч` : "", rest ? `${rest} мин` : ""].filter(Boolean).join(" ") || "0 мин");
}

/** What is still to be invoiced for a session: all of it, or the part a package did not cover. */
export function billAmount(c: { price: string | number; durationMin: number; packageId: string | null; packageMinutes: number | null }) {
  const price = Number(c.price);
  if (!c.packageId) return price;
  const over = Math.max(0, c.durationMin - (c.packageMinutes ?? c.durationMin));
  return Math.round((price * 100 * over) / c.durationMin) / 100;
}
