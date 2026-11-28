import type { Metadata } from "next";
import { asc, eq, or, isNull } from "drizzle-orm";
import { db } from "@/db";
import { mailAccount, mailSyncState, user } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";
import { MailGlobalSettings } from "./mail-global";
import { requireRole } from "@/lib/auth/session";
import { MailAccounts, type MailAccountRow } from "./mail-accounts";

export const metadata: Metadata = { title: "Почта" };

export default async function MailSettingsPage() {
  await requireRole("admin");
  const [accounts, users, states, settings] = await Promise.all([
    db.select().from(mailAccount).orderBy(asc(mailAccount.createdAt)),
    db.select({ id: user.id, name: user.name }).from(user).where(or(eq(user.banned, false), isNull(user.banned))).orderBy(asc(user.name)),
    db.select().from(mailSyncState),
    getSetting("mail"),
  ]);
  const rows: MailAccountRow[] = accounts.map((a) => ({
    id: a.id, email: a.email, displayName: a.displayName, provider: a.provider, username: a.username,
    imapHost: a.imapHost, imapPort: a.imapPort, imapSecure: a.imapSecure,
    smtpHost: a.smtpHost, smtpPort: a.smtpPort, smtpSecure: a.smtpSecure,
    ownerUserId: a.ownerUserId, ownerName: users.find((u) => u.id === a.ownerUserId)?.name ?? null,
    isActive: a.isActive,
    status: a.lastCheckAt ? { ok: !!a.lastCheckOk, at: a.lastCheckAt.toISOString(), message: a.lastCheckMessage ?? "" } : null,
    syncDays: a.syncDays, saveAttachments: a.saveAttachments, signature: a.signature,
    syncedAt: states.filter((s) => s.accountId === a.id).map((s) => s.syncedAt?.toISOString() ?? null).sort().at(-1) ?? null,
    syncError: states.find((s) => s.accountId === a.id && s.error)?.error ?? null,
  }));
  return (
    <div className="grid gap-4">
      <MailAccounts accounts={rows} users={users} />
      <MailGlobalSettings settings={settings.value} />
    </div>
  );
}
