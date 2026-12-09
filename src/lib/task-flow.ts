/**
 * Delegated tasks («поручения»): who checks the result, «Принял в работу», the result, returns and postponements.
 * Pure — used by server pages to describe a task to its viewer, and by the client components.
 */
import type { Postponement } from "@/db/schema";

type FlowSource = {
  status: string; reviewBy: string | null; assigneeId: string | null; isPrivate: boolean; ackAt: Date | string | null;
  result: string | null; reviewNote: string | null; returnedCount: number; postponements: Postponement[];
};

/** Delegated by someone (not one's own, not personal): its assignee finishes it with a result for `reviewBy` to check. */
export const isDelegated = (t: Pick<FlowSource, "reviewBy" | "assigneeId" | "isPrivate">) =>
  !!t.reviewBy && !!t.assigneeId && t.reviewBy !== t.assigneeId && !t.isPrivate;

export type TaskFlow = {
  delegated: boolean;
  /** Finishing it, I write a result and it goes for review. */
  finishWithResult: boolean;
  /** I may accept or return it (it is on review, and I set it — or I am an admin). */
  canReview: boolean;
  /** The assignee has not said «Принял» yet. */
  needsAck: boolean;
  /** …and that assignee is me. */
  canAck: boolean;
  result: string | null;
  reviewNote: string | null;
  returnedCount: number;
  postponed: number;
  lastReason: string | null;
  /** The postponements: when, to what, why. */
  history: { at: string; to: string | null; reason: string | null }[];
};

export function flowOf(t: FlowSource, meId: string, isAdmin: boolean): TaskFlow {
  const delegated = isDelegated(t);
  const last = t.postponements.at(-1);
  return {
    delegated,
    finishWithResult: delegated && t.assigneeId === meId && t.status === "open",
    canReview: delegated && t.status === "review" && (t.reviewBy === meId || isAdmin),
    needsAck: delegated && !t.ackAt && t.status === "open",
    canAck: delegated && !t.ackAt && t.status === "open" && t.assigneeId === meId,
    result: t.result, reviewNote: t.reviewNote, returnedCount: t.returnedCount,
    postponed: t.postponements.length, lastReason: last?.reason ?? null,
    history: t.postponements.map((p) => ({ at: p.at, to: p.to, reason: p.reason })),
  };
}

/** «перенесена 2 раза» */
export function timesRu(n: number) {
  const m10 = n % 10, m100 = n % 100;
  return `${n} ${m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? "раза" : "раз"}`;
}
