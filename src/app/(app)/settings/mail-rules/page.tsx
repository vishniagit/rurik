import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailLabel, mailRule } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { activeUsers } from "@/server/crm";
import { MailRulesView } from "./view";

export const metadata: Metadata = { title: "Метки и правила почты" };

export default async function MailRulesPage() {
  await requireRole("admin");
  const [labels, rules, accounts, users] = await Promise.all([
    db.select().from(mailLabel).orderBy(asc(mailLabel.position)),
    db.select().from(mailRule).orderBy(asc(mailRule.position), asc(mailRule.createdAt)),
    db.select({ id: mailAccount.id, email: mailAccount.email }).from(mailAccount).orderBy(asc(mailAccount.email)),
    activeUsers(),
  ]);
  return (
    <MailRulesView
      labels={labels.map((l) => ({ id: l.id, name: l.name, color: l.color }))}
      rules={rules.map((r) => ({ id: r.id, name: r.name, enabled: r.enabled, conditions: r.conditions, actions: r.actions, matched: r.matched }))}
      accounts={accounts}
      users={users}
    />
  );
}
