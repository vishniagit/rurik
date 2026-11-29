import { and, asc, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { client, user } from "@/db/schema";
import { CLIENT_STATUSES } from "@/lib/crm/constants";
import { toCsv } from "@/lib/csv";
import { audit } from "@/server/activity";
import { apiUser } from "@/server/api-auth";

export async function GET(req: Request) {
  const me = await apiUser(req);
  if (!me) return new Response("Unauthorized", { status: 401 });
  if (me.role === "observer") return new Response("Forbidden", { status: 403 });
  const { ownerScope } = await import("@/server/scope");
  const owner = await ownerScope({ id: me.id, role: me.role ?? "manager" });
  const rows = await db.select({ c: client, owner: user.name }).from(client).leftJoin(user, eq(user.id, client.ownerId))
    .where(and(isNull(client.deletedAt), owner ? eq(client.ownerId, owner) : undefined)).orderBy(asc(client.name));
  await audit(me.id, "clients.export", "client", undefined, { count: rows.length });
  const csv = toCsv([
    ["Название", "Тип", "Юридическое название", "ИНН", "КПП", "ОГРН", "Телефон", "Email", "Сайт", "Адрес", "Статус", "Источник", "Теги", "Ответственный", "Создан"],
    ...rows.map(({ c, owner }) => [
      c.name, c.kind === "company" ? "Компания" : "Частное лицо", c.legalName, c.inn, c.kpp, c.ogrn, c.phone, c.email, c.website, c.address,
      CLIENT_STATUSES[c.status].label, c.source, c.tags.join(", "), owner, c.createdAt.toISOString().slice(0, 10),
    ]),
  ]);
  const name = `ryurik-clients-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
}
