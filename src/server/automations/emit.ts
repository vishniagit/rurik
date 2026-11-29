import { enqueue } from "@/lib/queue";

export type AutomationEvent =
  | "deal.stage_changed" | "client.created" | "mail.received" | "invoice.overdue";
export type EventPayload = {
  clientId?: string | null; dealId?: string | null; stageId?: string | null; threadId?: string | null; messageId?: string | null;
  invoiceId?: string | null; days?: number; depth?: number;
  /** Unique per emitted event: job retries reuse it, so a rule fires once per event. */
  eventId?: string;
};

/** Fire-and-forget: automation rules run in the worker, never slowing down or breaking the user's action. */
export async function emitEvent(event: AutomationEvent, payload: EventPayload) {
  if ((payload.depth ?? 0) >= 2) return;
  const eventId = payload.eventId ?? crypto.randomUUID();
  await enqueue("automations.event", { event, payload: { ...payload, eventId } }, { attempts: 2, jobId: `auto-${event}-${eventId}` }).catch((e) => console.error("emitEvent failed", event, (e as Error).message));
}
