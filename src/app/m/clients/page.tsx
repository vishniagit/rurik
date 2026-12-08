import type { Metadata } from "next";
import { Search } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { CLIENT_STATUSES } from "@/lib/crm/constants";
import { formatAgo } from "@/lib/format";
import { listClients } from "@/server/crm";
import { ownerScope } from "@/server/scope";
import { Card, Empty, Row, Rows, Screen, initials } from "../ui";

export const metadata: Metadata = { title: "Клиенты" };

/** Clients, most recently active first; search by name, ИНН, phone, email or contact. */
export default async function ClientsPage({ searchParams }: PageProps<"/m/clients">) {
  const me = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const rows = (await listClients({ q: q || undefined, owner: "all", sort: "recent" }, me.id, await ownerScope(me))).slice(0, 100);
  return (
    <Screen title="Клиенты">
      <form className="dm-search" role="search" action="/m/clients">
        <Search className="size-5" aria-hidden />
        <input name="q" defaultValue={q} placeholder="Название, ИНН, телефон" aria-label="Поиск клиентов" type="search" enterKeyHint="search" />
      </form>
      <Card>
        {rows.length ? (
          <Rows inset>
            {rows.map((c) => (
              <Row key={c.id} title={c.name} href={`/m/clients/${c.id}`} chevron lead={initials(c.name)} leadTone={c.status === "lead" ? "accent" : undefined}
                sub={[c.status !== "active" ? CLIENT_STATUSES[c.status as keyof typeof CLIENT_STATUSES]?.label : null, c.phone, c.lastActivityAt ? formatAgo(c.lastActivityAt) : null].filter(Boolean).join(" · ")}
                meta={c.openDeals ? `${c.openDeals} сд.` : undefined} testId={`m-client-${c.name}`} />
            ))}
          </Rows>
        ) : <Empty>{q ? "Никого не нашли — проверьте написание." : "Клиентов пока нет."}</Empty>}
      </Card>
    </Screen>
  );
}
