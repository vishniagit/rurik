import type { Metadata } from "next";
import { and, asc, eq, gt, like } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, telegramLinkCode, user } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { isRole } from "@/lib/auth/permissions";
import { UsersTable, type UserRow } from "./users-table";

export const metadata: Metadata = { title: "Пользователи" };

export default async function UsersPage() {
  const me = await requireRole("admin");
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned, createdAt: user.createdAt, tgId: telegramAccount.chatId, tgName: telegramAccount.username })
    .from(user)
    .leftJoin(telegramAccount, eq(telegramAccount.userId, user.id))
    .orderBy(asc(user.createdAt));
  const invited = new Set((await db.select({ userId: telegramLinkCode.userId }).from(telegramLinkCode)
    .where(and(like(telegramLinkCode.code, "inv%"), gt(telegramLinkCode.expiresAt, new Date())))).map((x) => x.userId));
  const users: UserRow[] = rows.map((r) => ({
    invited: invited.has(r.id),
    id: r.id,
    name: r.name,
    email: r.email,
    role: isRole(r.role) ? r.role : "manager",
    active: !r.banned,
    createdAt: r.createdAt.toISOString(),
    telegram: r.tgId ? (r.tgName ? `@${r.tgName}` : "привязан") : null,
  }));
  return <UsersTable users={users} meId={me.id} />;
}
