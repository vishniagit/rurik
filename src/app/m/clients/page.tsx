import { LEADER_FOCUS } from "../mode";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Search } from "lucide-react";
import Link from "next/link";
import { SEGMENTS, parseSegment } from "@/lib/crm/constants";
import { requireUser } from "@/lib/auth/session";
import { CLIENT_STATUSES } from "@/lib/crm/constants";
import { formatAgo } from "@/lib/format";
import { listClients } from "@/server/crm";
import { ownerScope } from "@/server/scope";
import { Card, Empty, Row, Rows, Screen, initials } from "../ui";

export const metadata: Metadata = { title: "Клиенты" };

/** Clients, most recently active first; search by name, ИНН, phone, email or contact. */
export default async function ClientsPage({ searchParams }: PageProps<"/m/clients">) {
  if (LEADER_FOCUS) redirect("/m");
  const me = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const segment=parseSegment(sp.segment);
  const status=sp.status==="cold"?"cold":undefined;
  const rows = (await listClients({ segment,status,q: q || undefined, owner: "all", sort: "recent" }, me.id, await ownerScope(me))).slice(0, 100);
  return (
    <Screen title="Клиенты">
      <form className="dm-search" role="search" action="/m/clients">
        {segment && <input type="hidden" name="segment" value={segment}/>}
        {status && <input type="hidden" name="status" value={status}/>}
        <Search className="size-5" aria-hidden />
        <input name="q" defaultValue={q} placeholder="Название, ИНН, телефон" aria-label="Поиск клиентов" type="search" enterKeyHint="search" />
      </form>
      <nav className="flex flex-wrap gap-2 py-2 text-sm" aria-label="Группы контрагентов">
        {Object.entries({all:"В работе",...SEGMENTS,cold:"Холодные лиды"}).map(([v,label])=>
          <Link key={v} className={((status??segment??"all")===v?"bg-primary text-primary-foreground":"border bg-card")+" rounded-full px-3 py-2"}
            href={"/m/clients?"+(v==="cold"?"status=cold":v==="all"?"":"segment="+v)+"&q="+encodeURIComponent(q)}>{label}</Link>)}
      </nav>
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
