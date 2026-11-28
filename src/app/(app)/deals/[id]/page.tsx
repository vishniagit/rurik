import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { activeUsers, clientOptions, getDeal, listStages } from "@/server/crm";
import { DealView } from "./deal-view";
import { visibleAccountIds } from "@/server/mail/access";

export async function generateMetadata({ params }: PageProps<"/deals/[id]">): Promise<Metadata> {
  const { id } = await params;
  await requireUser();
  const d = /^[0-9a-f-]{36}$/.test(id) ? await getDeal(id) : null;
  return { title: d?.deal.title ?? "Сделка" };
}

export default async function DealPage({ params }: PageProps<"/deals/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await getDeal(id, await visibleAccountIds(me));
  if (!d) notFound();
  const [stages, users, clients] = await Promise.all([listStages(), activeUsers(), clientOptions()]);
  const iso = (x: Date | null) => x?.toISOString() ?? null;
  return (
    <DealView
      meId={me.id}
      deal={{ ...d.deal, createdAt: d.deal.createdAt.toISOString(), updatedAt: d.deal.updatedAt.toISOString(), closedAt: iso(d.deal.closedAt), deletedAt: null,
        clientName: d.clientName, stageName: d.stageName, stageColor: d.stageColor, stageKind: d.stageKind, ownerName: d.ownerName }}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      users={users} clients={clients}
      tasks={d.tasks.map(({ task: t, assigneeName }) => ({ id: t.id, title: t.title, description: t.description, dueAt: iso(t.dueAt), dueHasTime: t.dueHasTime, priority: t.priority,
        status: t.status, assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, recurrence: t.recurrence, assigneeName, clientName: d.clientName }))}
      events={d.events.map((e) => ({ id: e.id, title: e.title, startAt: e.startAt.toISOString(), allDay: e.allDay, location: e.location }))}
      docs={d.docs.map((x) => ({ ...x, createdAt: x.createdAt.toISOString() }))}
      notes={d.notes.map(({ note: n, authorName }) => ({ id: n.id, body: n.body, authorName, createdAt: n.createdAt.toISOString() }))}
      timeline={d.timeline.map(({ activity: a, actorName }) => ({ id: a.id, type: a.type, summary: a.summary, actorName, createdAt: a.createdAt.toISOString() }))}
      threads={d.threads.map((t) => ({ ...t, lastMessageAt: t.lastMessageAt.toISOString() }))}
    />
  );
}
