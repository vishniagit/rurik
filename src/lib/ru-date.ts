/** Pulls a due date/time out of a Russian phrase: «позвонить Ромашке завтра в 15:30» → title + date + time. */
export type ParsedTask = { title: string; date: string | null; time: string | null };

const WEEKDAYS: [RegExp, number][] = [
  [/понедельник(?:а|у)?/, 1], [/вторник(?:а|у)?/, 2], [/сред[уаые]/, 3], [/четверг(?:а|у)?/, 4], [/пятниц[уаые]/, 5], [/суббот[уаые]/, 6], [/воскресень[еяю]/, 0],
];
const MONTHS = ["январ", "феврал", "март", "апрел", "ма[йя]", "июн", "июл", "август", "сентябр", "октябр", "ноябр", "декабр"];
const B = "(?<![а-яёa-z0-9])";
const E = "(?![а-яёa-z0-9])";

const iso = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (base: Date, n: number) => new Date(base.getTime() + n * 86_400_000);

export function parseTaskText(input: string, now = new Date()): ParsedTask {
  let text = ` ${input.trim()} `;
  const todayMsk = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(now);
  const base = new Date(`${todayMsk}T12:00:00Z`);
  let date: string | null = null;
  let time: string | null = null;
  /** Try every occurrence until one is accepted, then cut it out of the title. */
  const take = (re: RegExp, fn: (m: RegExpExecArray) => boolean) => {
    for (const m of text.matchAll(new RegExp(re.source, "gi"))) {
      if (fn(m as RegExpExecArray)) {
        text = text.slice(0, m.index) + " " + text.slice(m.index! + m[0].length);
        return;
      }
    }
  };
  const re = (s: string) => new RegExp(s, "i");

  const nums: Record<string, number> = { один: 1, два: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10, одиннадцать: 11, двенадцать: 12 };
  const names = Object.keys(nums).join("|");
  take(re(`${B}через\\s+(?:(\\d{1,3}|${names})\\s+)?(час(?:а|ов)?|минут[уы]?)${E}`), (m) => {
    const n = m[1] ? nums[m[1].toLowerCase()] ?? Number(m[1]) : 1;
    const at = new Date(+now + n * (/час/i.test(m[2]) ? 60 : 1) * 60000);
    date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(at);
    time = new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", hour: "2-digit", minute: "2-digit" }).format(at);
    return true;
  });
  if (!time) take(re(`${B}(?:(?:в|до|к)\\s+)?([01]?\\d|2[0-3])[:.]([0-5]\\d)${E}(?!\\.\\d)`), (m) => {
    // «12.05» is a date, «в 12.30» a time: dots count as time only after «в».
    if (m[0].includes(".") && !/^\s*в\s/i.test(m[0])) return false;
    time = `${m[1].padStart(2, "0")}:${m[2]}`;
    return true;
  });
  // «в 11 часов», «в 3 часа дня», «в 7 вечера»
  if (!time) take(re(`${B}(?:в|к|до)\\s+([01]?\\d|2[0-3]|${names})${E}(?![.:]\\d)(?:\\s*(час(?:а|ов)?|ч)${E})?(?:\\s*(утра|дня|вечера|ночи)${E})?`), (m) => {
    if (!m[2] && !m[3] && (!/^\d+$/.test(m[1]) || !/(сегодня|завтра|понедельник|вторник|сред[уы]|четверг|пятниц|суббот|воскресень)/i.test(text))) return false;
    let h = nums[m[1].toLowerCase()] ?? Number(m[1]);
    const part = m[3]?.toLowerCase();
    if ((part === "дня" || part === "вечера") && h < 12) h += 12;
    if (part === "ночи" && h === 12) h = 0;
    time = `${String(h).padStart(2, "0")}:00`;
    return true;
  });

  if (!date) take(re(`${B}(сегодня|завтра|послезавтра)${E}`), (m) => {
    date = iso(addDays(base, { сегодня: 0, завтра: 1, послезавтра: 2 }[m[1].toLowerCase() as "сегодня"]));
    return true;
  });
  if (!date) take(re(`${B}через\\s+(\\d{1,3}\\s+)?(дн(?:я|ей|ь)|день|недел[юиь])${E}`), (m) => {
    const n = m[1] ? Number(m[1]) : 1;
    date = iso(addDays(base, /недел/i.test(m[2]) ? n * 7 : n));
    return true;
  });
  if (!date) {
    for (const [wd, day] of WEEKDAYS) {
      take(re(`${B}(?:в|во|до|к|на)\\s+(?:следующ(?:ий|ую|ее|его|ей)\\s+)?${wd.source}${E}`), () => {
        const diff = (day - base.getUTCDay() + 7) % 7 || 7;
        date = iso(addDays(base, diff));
        return true;
      });
      if (date) break;
    }
  }
  const build = (d: number, month: number, year?: number) => {
    let y = year ?? base.getUTCFullYear();
    if (year !== undefined && year < 100) y = 2000 + year;
    let candidate = new Date(Date.UTC(y, month, d, 12));
    if (candidate.getUTCDate() !== d) return null;
    if (year === undefined && candidate < addDays(base, -1)) candidate = new Date(Date.UTC(y + 1, month, d, 12));
    return iso(candidate);
  };
  // ДД.ММ[.ГГГГ] with a two-digit month, so «1.5 тонны», «версия 2.0» or «пункт 3.14» are not dates.
  if (!date) take(re(`${B}(?:до\\s+|к\\s+)?(\\d{1,2})\\.(\\d{2})(?:\\.(\\d{4}|\\d{2}))?${E}(?!\\s*(?:тонн|кг|г${E}|шт|%|руб|тыс|млн|м${E}|л${E}))`), (m) => {
    const month = Number(m[2]);
    if (month < 1 || month > 12) return false;
    const d = build(Number(m[1]), month - 1, m[3] ? Number(m[3]) : undefined);
    if (d) date = d;
    return !!d;
  });
  if (!date) take(re(`${B}(?:до\\s+|к\\s+)?(\\d{1,2})\\s+(${MONTHS.join("|")})[а-я]*${E}(?:\\s+(20\\d{2})(?:\\s*(?:года|г\\.?))?${E})?`), (m) => {
    const month = MONTHS.findIndex((x) => new RegExp(`^${x}`, "i").test(m[2]));
    const d = build(Number(m[1]), month, m[3] ? Number(m[3]) : undefined);
    if (d) date = d;
    return !!d;
  });
  if (time && !date) date = iso(base);
  const title = text.replace(/\s+/g, " ").replace(/\s+([,.!?])/g, "$1").trim().replace(/[,\s]+$/, "");
  return { title: title ? title[0].toUpperCase() + title.slice(1) : input.trim(), date, time };
}
