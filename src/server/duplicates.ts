"use server";

import { and, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";

const input = z.object({ name: z.string().max(300), inn: z.string().max(20), phone: z.string().max(60), email: z.string().max(200), exceptId: z.uuid().nullable() });

/** Existing clients that look like the one being typed: same ИНН, phone or email, or a very similar name. */
export async function findSimilarClients(raw: unknown): Promise<{ id: string; name: string; why: string }[]> {
  await requireUser();
  const p = input.safeParse(raw);
  if (!p.success) return [];
  const { name, exceptId } = p.data;
  const inn = p.data.inn.replace(/\D/g, ""), digits = p.data.phone.replace(/\D/g, "").slice(-10), email = p.data.email.trim().toLowerCase();
  const core = name.replace(/^\s*(ооо|оао|зао|пао|ао|ип)\s+/i, "").replace(/[«»"']/g, "").trim();
  const checks: { why: string; cond: SQL }[] = [];
  if (inn.length >= 10) checks.push({ why: "тот же ИНН", cond: sql`${client.inn} = ${inn}` });
  if (digits.length === 10) checks.push({ why: "тот же телефон", cond: sql`right(regexp_replace(coalesce(${client.phone}, ''), '\\D', '', 'g'), 10) = ${digits}` });
  if (email.includes("@")) checks.push({ why: "тот же email", cond: sql`lower(${client.email}) = ${email}` });
  if (core.length >= 4) checks.push({ why: "похожее название", cond: sql`similarity(regexp_replace(lower(${client.name}), '^(ооо|оао|зао|пао|ао|ип)\\s+|[«»"'']', '', 'g'), ${core.toLowerCase()}) > 0.55` });
  if (!checks.length) return [];
  // Existence only (name + reason): a manager limited to own clients still learns there is a duplicate, nothing more.
  const why = sql<string>`case ${sql.join(checks.map((c) => sql`when ${c.cond} then ${c.why}`), sql` `)} end`;
  return db.select({ id: client.id, name: client.name, why }).from(client)
    .where(and(isNull(client.deletedAt), exceptId ? ne(client.id, exceptId) : undefined, or(...checks.map((c) => c.cond))))
    .limit(4);
}
