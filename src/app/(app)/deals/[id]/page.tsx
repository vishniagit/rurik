import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { flowOf } from "@/lib/task-flow";
import { activeUsers, clientOptions, dictionary, getDeal, listStages } from "@/server/crm";
import { LossReason } from "@/components/crm/loss-reason";
import { CustomValues } from "@/components/crm/custom-values";
import { DealView } from "./deal-view";
import { visibleAccountIds } from "@/server/mail/access";
import { DealBilling } from "@/components/billing/deal-billing";
import { listBillingDocs, listProducts } from "@/server/billing/queries";
import { getSetting } from "@/lib/settings/store";
import { dealInScope, ownerScope } from "@/server/scope";
import { db } from "@/db";
import { dealItem } from "@/db/schema";
import { asc, eq } from "drizzle-orm";

export async function generateMetadata({ params }: PageProps<"/deals/[id]">): Promise<Metadata> {
  const { id } = await params;
  const me = await requireUser();
  const d = /^[0-9a-f-]{36}$/.test(id) && (await dealInScope(me, id)) ? await getDeal(id) : null;
  return { title: d?.deal.title ?? "Сделка" };
}

export default async function DealPage({ params }: PageProps<"/deals/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await getDeal(id, await visibleAccountIds(me), await ownerScope(me), me.id);
  if (!d) notFound();
  const [reasons, stages, users, clients, items, products, bdocs, company] = await Promise.all([
    dictionary("deal_loss_reason"),
    listStages(), activeUsers(), clientOptions(),
    db.select().from(dealItem).where(eq(dealItem.dealId, id)).orderBy(asc(dealItem.position)),
    listProducts(), listBillingDocs({ dealId: id }, 50), getSetting("company"),
  ]);
  const iso = (x: Date | null) => x?.toISOString() ?? null;
  return (
    <DealView
      meId={me.id}
      billing={<>
        {d.stageKind === "lost" ? <LossReason dealId={id} current={d.deal.lossReason} reasons={reasons.map((r) => r.value)} /> : null}
        <CustomValues entity="deal" values={d.deal.custom} />
        <DealBilling
          dealId={id} clientId={d.deal.clientId}
          items={items.map((i) => ({ productId: i.productId, name: i.name, unit: i.unit, qty: Number(i.qty), price: Number(i.price), discountPct: Number(i.discountPct), vatRate: i.vatRate }))}
          products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, price: p.price, vatRate: p.vatRate }))}
          docs={bdocs.map((b) => ({ id: b.id, kind: b.kind, number: b.number, date: b.date, dueDate: b.dueDate, status: b.status, total: b.total, paidTotal: b.paidTotal }))}
          defaultVat={company.value.vatMode === "vat" ? (company.value.vatRate as 22) : null}
        />
      </>}
      deal={{ ...d.deal, createdAt: d.deal.createdAt.toISOString(), updatedAt: d.deal.updatedAt.toISOString(), closedAt: iso(d.deal.closedAt), deletedAt: null,
        clientName: d.clientName, stageName: d.stageName, stageColor: d.stageColor, stageKind: d.stageKind, ownerName: d.ownerName }}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      users={users} clients={clients}
      tasks={d.tasks.map(({ task: t, assigneeName }) => ({ id: t.id, title: t.title, description: t.description, dueAt: iso(t.dueAt), dueHasTime: t.dueHasTime, priority: t.priority,
        status: t.status, assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, recurrence: t.recurrence, isPrivate: t.isPrivate, assigneeName, clientName: d.clientName,
        flow: flowOf(t, me.id, me.role === "admin") }))}
      events={d.events.map((e) => ({ id: e.id, title: e.title, startAt: e.startAt.toISOString(), allDay: e.allDay, location: e.location }))}
      docs={d.docs.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() }))}
      notes={d.notes.map(({ note: n, authorName }) => ({ id: n.id, body: n.body, authorName, createdAt: n.createdAt.toISOString() }))}
      timeline={d.timeline.map(({ activity: a, actorName }) => ({ id: a.id, type: a.type, summary: a.summary, actorName, createdAt: a.createdAt.toISOString() }))}
      threads={d.threads.map((t) => ({ ...t, lastMessageAt: t.lastMessageAt.toISOString() }))}
    />
  );
}
