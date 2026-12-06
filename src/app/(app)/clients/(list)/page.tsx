import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, allTags, dictionary, listClients, LIST_LIMIT } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { ClientsView } from "../clients-view";
import { getSetting } from "@/lib/settings/store";
import { ownerScope } from "@/server/scope";

export const metadata: Metadata = { title: "Клиенты" };

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const me = await requireUser();
  const sp = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const filters = { q: str(sp.q), status: str(sp.status), owner: str(sp.owner) ?? "all", tag: str(sp.tag), sort: (str(sp.sort) as "recent") ?? "recent" };
  const [all, users, sources, tags, dd] = await Promise.all([listClients(filters, me.id, await ownerScope(me)), activeUsers(), dictionary("client_source"), allTags(), getSetting("dadata")]);
  const rows = all.slice(0, LIST_LIMIT);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Клиенты" description="Компании и люди, с которыми работает команда" actions={<Link href="/clients/contacts" className="text-sm text-primary hover:underline">Все контакты →</Link>} />
      <ClientsView
        rows={rows.map((r) => ({ ...r, lastActivityAt: r.lastActivityAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }))}
        users={users}
        sources={sources.map((s) => s.value)}
        tags={tags}
        filters={filters}
        canLookup={!!dd.secret.apiKey}
        more={all.length > LIST_LIMIT}
      />
    </div>
  );
}
