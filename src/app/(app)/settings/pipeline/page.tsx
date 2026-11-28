import type { Metadata } from "next";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { deal } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { dictionary, listStages } from "@/server/crm";
import { PipelineSettings } from "./pipeline-settings";

export const metadata: Metadata = { title: "Воронка и справочники" };

export default async function PipelinePage() {
  await requireRole("admin");
  const [stages, sources, counts] = await Promise.all([
    listStages(),
    dictionary("client_source"),
    db.select({ stageId: deal.stageId, n: sql<number>`count(*)::int` }).from(deal).where(and(isNull(deal.deletedAt), eq(sql`true`, true))).groupBy(deal.stageId),
  ]);
  const n = new Map(counts.map((c) => [c.stageId, c.n]));
  return (
    <PipelineSettings
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind, deals: n.get(s.id) ?? 0 }))}
      sources={sources.map((s) => ({ id: s.id, value: s.value }))}
    />
  );
}
