import type { MEvent } from "./event-row";

/** A calendar row → what the meeting card needs (dates as strings for the client component). */
export const toMEvent = (e: { id: string; title: string; startAt: Date; endAt: Date; allDay: boolean; clientId: string | null; location: string | null; description: string | null; source: string }, clientName: string | null): MEvent => ({
  id: e.id, title: e.title, startAt: e.startAt.toISOString(), endAt: e.endAt.toISOString(), allDay: e.allDay,
  clientId: e.clientId, clientName, location: e.location, description: e.description, external: e.source === "caldav",
});
