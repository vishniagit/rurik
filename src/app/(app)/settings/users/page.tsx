import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { isRole } from "@/lib/auth/permissions";
import { UsersTable, type UserRow } from "./users-table";

export const metadata: Metadata = { title: "Пользователи" };

export default async function UsersPage() {
  const me = await requireRole("admin");
  const rows = await db
    .select({ id: user.id, name: user.name, email: user.email, role: user.role, banned: user.banned, createdAt: user.createdAt })
    .from(user)
    .orderBy(asc(user.createdAt));
  const users: UserRow[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    email: r.email,
    role: isRole(r.role) ? r.role : "manager",
    active: !r.banned,
    createdAt: r.createdAt.toISOString(),
  }));
  return <UsersTable users={users} meId={me.id} />;
}
