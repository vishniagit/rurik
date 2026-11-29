import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { automationRule, mailAccount } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { activeUsers, listStages } from "@/server/crm";
import { recentRuns } from "@/server/automations/engine";
import { AutomationsView } from "./view";

export const metadata: Metadata = { title: "Автоматизации" };

export default async function AutomationsPage() {
  await requireRole("admin");
  const [rules, runs, stages, users, templates, accounts] = await Promise.all([
    db.select().from(automationRule).orderBy(asc(automationRule.createdAt)), recentRuns(), listStages(), activeUsers(), getSetting("templates"),
    db.select({ id: mailAccount.id, email: mailAccount.email }).from(mailAccount),
  ]);
  return (
    <AutomationsView
      rules={rules.map((r) => ({ id: r.id, name: r.name, enabled: r.enabled, trigger: r.trigger, actions: r.actions, runCount: r.runCount, lastRunAt: r.lastRunAt?.toISOString() ?? null }))}
      runs={runs.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() }))}
      stages={stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))}
      users={users} templates={templates.value.items.map((t) => ({ id: t.id, name: t.name }))} accounts={accounts}
    />
  );
}
