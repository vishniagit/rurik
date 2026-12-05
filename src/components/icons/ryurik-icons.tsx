import { forwardRef, type SVGProps } from "react";

/**
 * Рюрик's own duotone icon set: a 1.7px outline plus a soft fill (16% of the current colour), on a 24px grid.
 * Drop-in for lucide icons in navigation and headers: same props (className, strokeWidth), colour via `currentColor`.
 */
type IconProps = SVGProps<SVGSVGElement> & { size?: number | string; strokeWidth?: number | string };
type Part = { d: string; fill?: boolean };

function make(name: string, parts: Part[]) {
  const Icon = forwardRef<SVGSVGElement, IconProps>(({ size = 24, strokeWidth = 1.7, className, ...rest }, ref) => (
    <svg
      ref={ref} xmlns="http://www.w3.org/2000/svg" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      className={["ry-icon", className].filter(Boolean).join(" ")} aria-hidden="true" {...rest}
    >
      {parts.map((p, i) => (p.fill ? <path key={i} d={p.d} fill="currentColor" fillOpacity={0.16} stroke="none" /> : <path key={i} d={p.d} />))}
    </svg>
  ));
  Icon.displayName = name;
  return Icon;
}

const f = (d: string): Part => ({ d, fill: true });
const s = (d: string): Part => ({ d });

export const IconDashboard = make("IconDashboard", [
  f("M4 4h7v9H4z"), s("M4 4h7v9H4z"), s("M13 4h7v5h-7z"), s("M13 11h7v9h-7z"), s("M4 15h7v5H4z"),
]);
export const IconInbox = make("IconInbox", [
  f("M3.5 13.5h4.2l1.6 2.5h5.4l1.6-2.5h4.2V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"),
  s("M3.5 13.5 6 6.2A1.5 1.5 0 0 1 7.4 5.2h9.2A1.5 1.5 0 0 1 18 6.2l2.5 7.3V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z"),
  s("M3.5 13.5h4.2l1.6 2.5h5.4l1.6-2.5h4.2"), s("M12 3v6.5"), s("m9.5 7.2 2.5 2.5 2.5-2.5"),
]);
export const IconClients = make("IconClients", [
  f("M3.5 20c.3-3.6 2.6-6 6-6s5.7 2.4 6 6z"), s("M3.5 20c.3-3.6 2.6-6 6-6s5.7 2.4 6 6"), s("M9.5 11a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4z"),
  s("M15.5 4.8a3 3 0 0 1 0 5.9"), s("M17.6 14.4c1.8.7 2.8 2.6 2.9 5.6"),
]);
export const IconConsultations = make("IconConsultations", [
  f("M3.5 5.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3a2 2 0 0 1-2-2z"),
  s("M3.5 5.5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-3.5 3v-3a2 2 0 0 1-2-2z"),
  s("M18 8.5h.5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2v3l-3.5-3h-3a2 2 0 0 1-1.8-1.1"), s("M7 7.2h5"), s("M7 9.6h3"),
]);
export const IconDeals = make("IconDeals", [
  f("M4 4.5h16l-6 7.5v6.3l-4 1.7v-8z"), s("M4 4.5h16l-6 7.5v6.3l-4 1.7v-8z"), s("M7.6 8.5h8.8"),
]);
export const IconFinance = make("IconFinance", [
  f("M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z"), s("M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z"),
  s("M10 16.5v-9h3a2.3 2.3 0 0 1 0 4.6h-4"), s("M8.8 14.4h4.8"),
]);
export const IconTasks = make("IconTasks", [
  f("M4 4h5v5H4z"), s("M4 4h5v5H4z"), s("m5.4 6.6 1.2 1.2 2.2-2.4"), s("M12.5 6.5H20"), s("M4 15h5v5H4z"), s("M12.5 17.5H20"),
]);
export const IconMail = make("IconMail", [
  f("M3.5 6.5 12 12.8l8.5-6.3V17a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17z"),
  s("M5 5.5h14A1.5 1.5 0 0 1 20.5 7v10a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 17V7A1.5 1.5 0 0 1 5 5.5z"), s("m4 7 8 5.8L20 7"),
]);
export const IconChats = make("IconChats", [
  f("M20.5 11.5a7.5 7 0 0 1-10.9 6.3L4.5 19l1.3-4.2A7 7 0 0 1 4.5 11a7.5 7 0 0 1 16 .5z"),
  s("M20.5 11.5a7.5 7 0 0 1-10.9 6.3L4.5 19l1.3-4.2A7 7 0 0 1 4.5 11a7.5 7 0 0 1 16 .5z"), s("M9 11h.01"), s("M12.5 11h.01"), s("M16 11h.01"),
]);
export const IconDocuments = make("IconDocuments", [
  f("M3.5 8.5h17v9.5a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"),
  s("M3.5 18V6A1.5 1.5 0 0 1 5 4.5h4.2l2 2.3H19A1.5 1.5 0 0 1 20.5 8.3V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"), s("M3.5 9.5h17"),
]);
export const IconKnowledge = make("IconKnowledge", [
  f("M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5z"), s("M12 6.5C10 5 7 4.5 4 5v13.5c3-.5 6 0 8 1.5"),
  s("M12 6.5c2-1.5 5-2 8-1.5v13.5c-3-.5-6 0-8 1.5z"), s("M12 6.5V20"),
]);
export const IconReports = make("IconReports", [
  f("M14.5 9h4v11h-4z"), s("M4 20h16.5"), s("M5.5 13h4v7h-4z"), s("M14.5 9h4v11h-4z"), s("M10 4h4v16h-4z"),
]);
export const IconCalendar = make("IconCalendar", [
  f("M3.5 9.5h17V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"),
  s("M5 5.5h14A1.5 1.5 0 0 1 20.5 7v11a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18V7A1.5 1.5 0 0 1 5 5.5z"), s("M3.5 9.5h17"),
  s("M8 3.5v4"), s("M16 3.5v4"), s("M14.5 13.5h2v2h-2z"),
]);
export const IconAssistant = make("IconAssistant", [
  f("M12 3.5c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6z"),
  s("M12 3.5c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6z"), s("M18.5 15.5c.3 1.6 1 2.3 2.5 2.5-1.5.2-2.2.9-2.5 2.5-.3-1.6-1-2.3-2.5-2.5 1.5-.2 2.2-.9 2.5-2.5z"),
]);
export const IconSettings = make("IconSettings", [
  f("M7 4.5h3v5H7z"), f("M14 14.5h3v5h-3z"), s("M4 7h3"), s("M10 7h10"), s("M7 4.5h3v5H7z"), s("M4 17h10"), s("M17 17h3"), s("M14 14.5h3v5h-3z"),
]);
export const IconBell = make("IconBell", [
  f("M6 10a6 6 0 0 1 12 0c0 4.5 1.8 6 1.8 6H4.2S6 14.5 6 10z"), s("M6 10a6 6 0 0 1 12 0c0 4.5 1.8 6 1.8 6H4.2S6 14.5 6 10z"), s("M10 19.5a2.2 2.2 0 0 0 4 0"),
]);
export const IconSearch = make("IconSearch", [
  f("M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z"), s("M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13z"), s("m15.5 15.5 4.5 4.5"),
]);
export const IconMore = make("IconMore", [
  f("M4 4h7v7H4z"), s("M4 4h7v7H4z"), s("M13 4h7v7h-7z"), s("M4 13h7v7H4z"), s("M16.5 13v7"), s("M13 16.5h7"),
]);

export const RYURIK_ICONS = {
  IconDashboard, IconInbox, IconClients, IconConsultations, IconDeals, IconFinance, IconTasks, IconMail, IconChats,
  IconDocuments, IconKnowledge, IconReports, IconCalendar, IconAssistant, IconSettings, IconBell, IconSearch, IconMore,
};
