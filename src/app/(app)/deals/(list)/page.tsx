import type { Metadata } from "next";
import { ownerScope } from "@/server/scope";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, clientOptions, listDealsBoard, listStages } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { DealsBoard } from "../deals-board";

export const metadata: Metadata = { title: "Сделки" };

export default async function DealsPage({ searchParams }: PageProps<"/deals">) {
  const me = await requireUser();
  const sp = await searchParams;
  const owner = sp.owner === "me" ? "me" : "all";
  const [stages, deals, users, clients] = await Promise.all([listStages(), listDealsBoard({ owner }, me.id, await ownerScope(me)), activeUsers(), clientOptions()]);
  return (
    <div className="flex w-full flex-1 flex-col gap-5">
      <PageHeader title="Сделки" description="Перетаскивайте карточки между этапами воронки" />
      <DealsBoard
        owner={owner}
        stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color, kind: s.kind }))}
        deals={deals.map((d) => ({ ...d, updatedAt: d.updatedAt.toISOString() }))}
        users={users}
        clients={clients}
      />
    </div>
  );
}
