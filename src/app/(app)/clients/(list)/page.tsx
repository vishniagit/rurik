import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, allTags, dictionary, directoryCounts, listClients, LIST_LIMIT } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { ClientsView } from "../clients-view";
import { getSetting } from "@/lib/settings/store";
import { ownerScope } from "@/server/scope";
import { parseSegment } from "@/lib/crm/constants";

export const metadata: Metadata = { title: "Контрагенты" };

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const me = await requireUser();
  const sp = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const filters = { segment: parseSegment(sp.segment), q: str(sp.q), status: str(sp.status), owner: str(sp.owner) ?? "all", tag: str(sp.tag), sort: (str(sp.sort) as "recent") ?? "recent" };
  const scope = await ownerScope(me);
  const [all, users, sources, tags, dd, counts] = await Promise.all([listClients(filters, me.id, scope), activeUsers(), dictionary("client_source"), allTags(), getSetting("dadata"), directoryCounts(filters,me.id,scope)]);
  const rows = all.slice(0, LIST_LIMIT);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Контрагенты" description="Карточки организаций, контакты и история отношений" actions={<Link href="/clients/contacts" className="text-sm text-primary hover:underline">Все контакты →</Link>} />
      <ClientsView
        counts={counts}
        canEdit={me.role!=="observer"}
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
