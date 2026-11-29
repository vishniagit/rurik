/** Tiny iCalendar (RFC 5545) helpers: parse VEVENTs from invitations, build a feed. */

export type IcsEvent = { uid: string | null; summary: string; description: string | null; location: string | null; start: Date; end: Date; allDay: boolean };

function unfold(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "");
}

function unescape(v: string) {
  return v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
}

/** UTC offset (minutes) of an IANA zone at a given wall-clock time; null if the zone is unknown. */
function zoneOffsetMinutes(tz: string, wall: Date): number | null {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(wall).map((p) => [p.type, p.value]));
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return Math.round((asUtc - wall.getTime()) / 60000);
  } catch {
    return null;
  }
}

const WINDOWS_TZ: Record<string, string> = {
  "Russian Standard Time": "Europe/Moscow", "Ekaterinburg Standard Time": "Asia/Yekaterinburg", "N. Central Asia Standard Time": "Asia/Novosibirsk",
  "North Asia Standard Time": "Asia/Krasnoyarsk", "North Asia East Standard Time": "Asia/Irkutsk", "Yakutsk Standard Time": "Asia/Yakutsk",
  "Vladivostok Standard Time": "Asia/Vladivostok", "Kaliningrad Standard Time": "Europe/Kaliningrad", "Samara Standard Time": "Europe/Samara",
  "W. Europe Standard Time": "Europe/Berlin", "GMT Standard Time": "Europe/London", "Eastern Standard Time": "America/New_York", "UTC": "UTC",
};

/** DTSTART value → Date. Handles UTC (Z), TZID (IANA or Windows names), floating (Moscow), and DATE (all-day). */
function parseDate(value: string, params: string): { date: Date; allDay: boolean } {
  if (/VALUE=DATE(?!-)/i.test(params) || /^\d{8}$/.test(value)) {
    const [y, m, d] = [value.slice(0, 4), value.slice(4, 6), value.slice(6, 8)];
    return { date: new Date(`${y}-${m}-${d}T00:00:00+03:00`), allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/.exec(value);
  if (!m) return { date: new Date(NaN), allDay: false };
  const iso = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? "00"}`;
  if (m[7]) return { date: new Date(`${iso}Z`), allDay: false };
  const tzid = /TZID=("?)([^;:"]+)\1/i.exec(params)?.[2];
  const zone = tzid ? WINDOWS_TZ[tzid] ?? tzid : "Europe/Moscow";
  const wallUtc = new Date(`${iso}Z`);
  let off = zoneOffsetMinutes(zone, wallUtc);
  if (off === null) off = 180;
  // Second pass corrects for DST transitions between the guess and the real instant.
  const first = new Date(wallUtc.getTime() - off * 60000);
  const off2 = zoneOffsetMinutes(zone, first) ?? off;
  return { date: new Date(wallUtc.getTime() - off2 * 60000), allDay: false };
}

export function parseIcs(text: string): IcsEvent[] {
  const out: IcsEvent[] = [];
  for (const block of unfold(text).split("BEGIN:VEVENT").slice(1)) {
    const body = block.split("END:VEVENT")[0];
    const props = new Map<string, { params: string; value: string }>();
    for (const line of body.split("\n")) {
      const i = line.indexOf(":");
      if (i < 1) continue;
      const [name, ...params] = line.slice(0, i).split(";");
      if (!props.has(name.toUpperCase())) props.set(name.toUpperCase(), { params: params.join(";"), value: line.slice(i + 1).trim() });
    }
    const ds = props.get("DTSTART");
    if (!ds) continue;
    const start = parseDate(ds.value, ds.params);
    if (isNaN(start.date.getTime())) continue;
    const de = props.get("DTEND");
    let end = de ? parseDate(de.value, de.params).date : new Date(start.date.getTime() + (start.allDay ? 86_400_000 : 3_600_000));
    if (isNaN(end.getTime()) || end <= start.date) end = new Date(start.date.getTime() + 3_600_000);
    out.push({
      uid: props.get("UID")?.value ?? null,
      summary: unescape(props.get("SUMMARY")?.value ?? "Событие"),
      description: props.get("DESCRIPTION") ? unescape(props.get("DESCRIPTION")!.value) : null,
      location: props.get("LOCATION") ? unescape(props.get("LOCATION")!.value) : null,
      start: start.date, end, allDay: start.allDay,
    });
  }
  return out;
}

const icsEscape = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
const icsDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsDay = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(d).replace(/-/g, "");

function fold(line: string) {
  const out: string[] = [];
  let rest = line;
  while (Buffer.byteLength(rest) > 73) {
    let n = 73;
    while (Buffer.byteLength(rest.slice(0, n)) > 73) n--;
    out.push(rest.slice(0, n));
    rest = rest.slice(n);
  }
  out.push(rest);
  return out.join("\r\n ");
}

export function buildIcs(name: string, events: { id: string; uid?: string; title: string; description: string | null; location: string | null; startAt: Date; endAt: Date; allDay: boolean; updatedAt: Date }[]) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Ryurik//CRM//RU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", `X-WR-CALNAME:${icsEscape(name)}`, "X-WR-TIMEZONE:Europe/Moscow"];
  for (const e of events) {
    lines.push("BEGIN:VEVENT", `UID:${e.uid ?? `${e.id}@ryurik`}`, `DTSTAMP:${icsDate(e.updatedAt)}`);
    // DTEND is exclusive: our all-day events end at 23:59 of the last day, so add a minute to reach the next day.
    if (e.allDay) lines.push(`DTSTART;VALUE=DATE:${icsDay(e.startAt)}`, `DTEND;VALUE=DATE:${icsDay(new Date(Math.max(e.endAt.getTime() + 60_000, e.startAt.getTime() + 86_400_000)))}`);
    else lines.push(`DTSTART:${icsDate(e.startAt)}`, `DTEND:${icsDate(e.endAt)}`);
    lines.push(`SUMMARY:${icsEscape(e.title)}`);
    if (e.location) lines.push(`LOCATION:${icsEscape(e.location)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsEscape(e.description)}`);
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

/**
 * Change only title/time/place/description of the first VEVENT in a server's ICS, keeping everything else
 * (attendees, alarms, timezones). Returns null for recurring events — those are not edited from Рюрик.
 */
export function patchIcs(data: string, e: { title: string; description: string | null; location: string | null; startAt: Date; endAt: Date; allDay: boolean }) {
  const unfolded = data.replace(/\r?\n[ \t]/g, "");
  if (/^RRULE[:;]/m.test(unfolded) || (unfolded.match(/BEGIN:VEVENT/g) ?? []).length > 1) return null;
  const start = unfolded.indexOf("BEGIN:VEVENT"), end = unfolded.indexOf("END:VEVENT", start);
  if (start < 0 || end < 0) return null;
  const keep = unfolded.slice(start, end).split(/\r?\n/).filter((l) => l && !/^(SUMMARY|DTSTART|DTEND|DURATION|LOCATION|DESCRIPTION|DTSTAMP|LAST-MODIFIED)[:;]/.test(l));
  const fresh = [
    `DTSTAMP:${icsDate(new Date())}`,
    ...(e.allDay
      ? [`DTSTART;VALUE=DATE:${icsDay(e.startAt)}`, `DTEND;VALUE=DATE:${icsDay(new Date(Math.max(e.endAt.getTime() + 60_000, e.startAt.getTime() + 86_400_000)))}`]
      : [`DTSTART:${icsDate(e.startAt)}`, `DTEND:${icsDate(e.endAt)}`]),
    `SUMMARY:${icsEscape(e.title)}`,
    ...(e.location ? [`LOCATION:${icsEscape(e.location)}`] : []),
    ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []),
  ];
  const vevent = [...keep, ...fresh].map(fold).join("\r\n");
  return `${unfolded.slice(0, start).replace(/\r?\n/g, "\r\n")}${vevent}\r\n${unfolded.slice(end).replace(/\r?\n/g, "\r\n")}`;
}
