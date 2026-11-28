"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull, sql } from "drizzle-orm";
import { db } from "@/db";
import { client } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { parseCsv, type ClientField } from "@/lib/csv";
import { audit, logActivity } from "@/server/activity";

export async function importClients(csv: string, mapping: Record<number, ClientField | null>) {
  const me = await requireRole("admin");
  const rows = parseCsv(csv);
  if (rows.length < 2) return { ok: false, error: "В файле нет строк с данными" };
  const nameCol = Object.entries(mapping).find(([, f]) => f === "name")?.[0];
  if (nameCol === undefined) return { ok: false, error: "Укажите колонку с названием клиента" };
  let created = 0, skipped = 0;
  const errors: string[] = [];
  for (const [i, r] of rows.slice(1).entries()) {
    const v: Partial<Record<ClientField, string>> = {};
    for (const [col, field] of Object.entries(mapping)) if (field) v[field] = (r[Number(col)] ?? "").trim();
    if (!v.name) { skipped++; continue; }
    const inn = v.inn?.replace(/\D/g, "") || null;
    if (inn && !/^(\d{10}|\d{12})$/.test(inn)) { errors.push(`Строка ${i + 2}: неверный ИНН «${v.inn}»`); }
    const validInn = inn && /^(\d{10}|\d{12})$/.test(inn) ? inn : null;
    const [dup] = await db.select({ id: client.id }).from(client)
      .where(and(isNull(client.deletedAt), validInn ? eq(client.inn, validInn) : sql`lower(${client.name}) = lower(${v.name})`)).limit(1);
    if (dup) { skipped++; continue; }
    const [c] = await db.insert(client).values({
      name: v.name.slice(0, 200), kind: validInn?.length === 12 ? "person" : "company", legalName: v.legalName || null, inn: validInn,
      kpp: v.kpp?.replace(/\D/g, "") || null, ogrn: v.ogrn?.replace(/\D/g, "") || null, phone: v.phone || null,
      email: v.email && /@/.test(v.email) ? v.email.toLowerCase() : null, website: v.website || null, address: v.address || null,
      source: v.source || "Импорт", description: v.description || null,
      tags: (v.tags ?? "").split(/[,;]/).map((t) => t.trim()).filter(Boolean).slice(0, 20), ownerId: me.id, createdBy: me.id,
    }).returning({ id: client.id });
    await logActivity({ clientId: c.id, type: "client_created", summary: `${v.name} (импорт)`, actorId: me.id });
    created++;
  }
  await audit(me.id, "clients.import", "client", undefined, { created, skipped, errors: errors.length });
  revalidatePath("/clients");
  return { ok: true, created, skipped, errors: errors.slice(0, 20) };
}
