import "server-only";
import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { activity, auditLog, client } from "@/db/schema";

type Db = typeof db;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export async function logActivity(
  input: {
    clientId?: string | null; dealId?: string | null; type: string; summary: string;
    refType?: string; refId?: string; meta?: Record<string, unknown>; actorId?: string | null;
  },
  tx: Db | Tx = db,
) {
  await tx.insert(activity).values({
    clientId: input.clientId ?? null, dealId: input.dealId ?? null, type: input.type, summary: input.summary.slice(0, 500),
    refType: input.refType, refId: input.refId, meta: input.meta ?? {}, actorId: input.actorId ?? null,
  });
  if (input.clientId) await tx.update(client).set({ lastActivityAt: sql`now()` }).where(eq(client.id, input.clientId));
}

export async function audit(actorId: string | null, action: string, entity?: string, entityId?: string, details: Record<string, unknown> = {}) {
  await db.insert(auditLog).values({ actorId, action, entity, entityId, details });
}
