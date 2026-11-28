import type { Metadata } from "next";
import Link from "next/link";
import { and, asc, eq, ilike, isNull, or } from "drizzle-orm";
import { db } from "@/db";
import { client, contact } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import { PageHeader } from "@/components/app/page-header";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ContactsSearch } from "./search";

export const metadata: Metadata = { title: "Контакты" };

export default async function ContactsPage({ searchParams }: PageProps<"/clients/contacts">) {
  await requireUser();
  const { q } = await searchParams;
  const like = typeof q === "string" && q.trim() ? `%${q.trim()}%` : null;
  const rows = await db.select({ c: contact, clientName: client.name }).from(contact).innerJoin(client, eq(client.id, contact.clientId))
    .where(and(isNull(client.deletedAt), like ? or(ilike(contact.name, like), ilike(contact.email, like), ilike(contact.phone, like), ilike(contact.position, like), ilike(client.name, like)) : undefined))
    .orderBy(asc(contact.name)).limit(500);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Контакты" description="Все контактные лица всех клиентов" actions={<Link href="/clients" className="text-sm text-primary hover:underline">← Клиенты</Link>} />
      <ContactsSearch q={typeof q === "string" ? q : ""} />
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Имя</TableHead><TableHead>Клиент</TableHead><TableHead className="hidden md:table-cell">Телефон</TableHead><TableHead className="hidden md:table-cell">Email</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 ? <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Контактов не найдено</TableCell></TableRow> : rows.map(({ c, clientName }) => (
              <TableRow key={c.id}>
                <TableCell><div className="font-medium">{c.name}</div>{c.position ? <div className="text-xs text-muted-foreground">{c.position}</div> : null}</TableCell>
                <TableCell><Link href={`/clients/${c.clientId}`} className="text-primary hover:underline">{clientName}</Link></TableCell>
                <TableCell className="hidden tabular md:table-cell">{c.phone ? <a href={`tel:${c.phone}`} className="hover:underline">{c.phone}</a> : "—"}</TableCell>
                <TableCell className="hidden md:table-cell">{c.email ? <a href={`mailto:${c.email}`} className="hover:underline">{c.email}</a> : "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
