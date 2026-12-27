import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, allTags, dictionary, directoryCounts, listClients } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { ClientsView } from "../clients-view";
import { getSetting } from "@/lib/settings/store";
import { ownerScope } from "@/server/scope";
import { parseSegment } from "@/lib/crm/constants";
import { directoryPage, directoryStatus } from "@/lib/crm/directory";

export const metadata: Metadata = { title: "Контрагенты" };

export default async function ClientsPage({ searchParams }: PageProps<"/clients">) {
  const me = await requireUser();
  const sp = await searchParams;
  const str = (v: unknown) => (typeof v === "string" ? v : undefined);
  const sort = sp.sort === "name" || sp.sort === "created" ? sp.sort : "recent";
  const filters = { segment: parseSegment(sp.segment), q: str(sp.q)?.trim(), status: directoryStatus(str(sp.status)), owner: str(sp.owner) ?? "all", tag: str(sp.tag), sort } as const;
  const scope = await ownerScope(me);
  const [users, sources, tags, dd, {counts, total}] = await Promise.all([
    activeUsers(), dictionary("client_source"), allTags(scope), getSetting("dadata"), directoryCounts(filters,me.id,scope),
  ]);
  const pagination = directoryPage(str(sp.page), total);
  const rows = total ? await listClients(filters, me.id, scope, pagination.offset) : [];
  return (
    <div className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-3 sm:gap-5">
      <PageHeader className="max-sm:flex-row max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:[&_p]:hidden" title="Контрагенты" description="Карточки организаций, контакты и история отношений" actions={<Link href="/clients/contacts" className="text-sm text-primary hover:underline">Все контакты →</Link>} />
      <ClientsView
        counts={counts}
        canEdit={me.role!=="observer"}
        rows={rows.map((r) => ({ ...r, lastActivityAt: r.lastActivityAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString() }))}
        users={users}
        sources={sources.map((s) => s.value)}
        tags={tags}
        filters={filters}
        canLookup={!!dd.secret.apiKey}
        pagination={pagination}
      />
    </div>
  );
}
