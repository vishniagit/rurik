import type { Metadata } from "next";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { aiFeedback } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { aiUsageThisMonth } from "@/server/inbox/queries";
import { AiBehaviourForm } from "./form";

export const metadata: Metadata = { title: "Настройки AI" };

export default async function AiSettingsPage() {
  await requireRole("admin");
  const [ai, usage, [fb]] = await Promise.all([getSetting("ai"), aiUsageThisMonth(), db.select({ n: sql<number>`count(*)::int` }).from(aiFeedback)]);
  return <AiBehaviourForm settings={ai.value} hasKey={!!ai.secret.apiKey} usage={usage} feedbackCount={fb?.n ?? 0} />;
}
