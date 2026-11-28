import { and, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { client, contact } from "@/db/schema";

export const PUBLIC_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yandex.ru", "ya.ru", "yandex.com", "yandex.by", "yandex.kz", "mail.ru", "bk.ru", "inbox.ru", "list.ru",
  "internet.ru", "rambler.ru", "lenta.ru", "outlook.com", "hotmail.com", "live.com", "icloud.com", "me.com", "yahoo.com", "proton.me", "protonmail.com", "gmx.com",
]);

export const domainOf = (addr: string) => addr.split("@")[1]?.toLowerCase().trim() ?? "";

/** Find a client for any of the addresses: exact contact/client email first, then a corporate domain. */
export async function findClientByEmails(addresses: string[], ownDomains: string[] = []): Promise<string | null> {
  const emails = [...new Set(addresses.map((a) => a.toLowerCase().trim()).filter(Boolean))];
  if (!emails.length) return null;
  const list = sql.join(emails.map((e) => sql`${e}`), sql`, `);
  const [byContact] = await db
    .select({ id: contact.clientId })
    .from(contact)
    .innerJoin(client, eq(client.id, contact.clientId))
    .where(and(isNull(client.deletedAt), sql`lower(${contact.email}) in (${list})`))
    .limit(1);
  if (byContact) return byContact.id;
  const [byClient] = await db.select({ id: client.id }).from(client).where(and(isNull(client.deletedAt), sql`lower(${client.email}) in (${list})`)).limit(1);
  if (byClient) return byClient.id;
  const domains = [...new Set(emails.map(domainOf))].filter((d) => d && !PUBLIC_DOMAINS.has(d) && !ownDomains.includes(d));
  if (!domains.length) return null;
  const dl = sql.join(domains.map((d) => sql`${d}`), sql`, `);
  const [byDomain] = await db
    .select({ id: client.id })
    .from(client)
    .where(and(isNull(client.deletedAt), or(sql`${client.emailDomains} && array[${dl}]::text[]`, sql`split_part(lower(${client.email}), '@', 2) in (${dl})`)))
    .limit(1);
  return byDomain?.id ?? null;
}
