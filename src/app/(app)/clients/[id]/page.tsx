import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { flowOf } from "@/lib/task-flow";
import { activeUsers, clientOptions, dictionary, getClient, listStages } from "@/server/crm";
import { listDocuments, listFolders } from "@/server/documents/queries";
import { listThreads, mailAccountsForUser } from "@/server/mail/queries";
import { visibleAccountIds } from "@/server/mail/access";
import { ClientCard } from "./client-card";
import { ClientSnapshot } from "./snapshot";
import { getSetting } from "@/lib/settings/store";
import { ownerScope } from "@/server/scope";
import { ClientFinance } from "@/components/billing/client-finance";
import { ClientConsulting } from "@/components/consulting/client-consulting";
import { CustomValues } from "@/components/crm/custom-values";

export async function generateMetadata({ params }: PageProps<"/clients/[id]">): Promise<Metadata> {
  const { id } = await params;
  // The tab title is a read too: only for a client this person may open.
  const me = await requireUser();
  const c = /^[0-9a-f-]{36}$/.test(id) ? await getClient(id, await ownerScope(me)) : null;
  return { title: c?.name ?? "Клиент" };
}

export default async function ClientPage({ params }: PageProps<"/clients/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = await getClient(id, await ownerScope(me), me.id);
  if (!c) notFound();
  const [dd, users, stages, sources, clients, docs, threads, accounts] = await Promise.all([
    getSetting("dadata"),
    activeUsers(), listStages(), dictionary("client_source"), clientOptions(), listDocuments({ clientId: id }),
    listThreads({ clientId: id, box: "all", accountIds: await visibleAccountIds(me) }, 50), mailAccountsForUser(me.id),
  ]);
  const iso = (d: Date | null) => d?.toISOString() ?? null;
  return (
    <ClientCard
      me={{ id: me.id, role: me.role }}
      canLookup={!!dd.secret.apiKey}
      registry={{ director: c.director, directorPost: c.directorPost, okved: c.okved, status: c.registryStatus, checkedAt: iso(c.registryCheckedAt) }}
      snapshot={<ClientSnapshot clientId={c.id} viewerId={me.id}
        docs={docs.slice(0, 5).map((d) => ({ id: d.id, title: d.title, createdAt: d.createdAt.toISOString(), folderName: d.folderName }))}
        threads={threads.slice(0, 5).map((t) => ({ id: t.id, subject: t.subject, lastFrom: t.lastFrom, lastMessageAt: t.lastMessageAt.toISOString() }))} />}
      finance={<><CustomValues entity="client" values={c.custom} /><ClientConsulting clientId={c.id} meId={me.id} readOnly={me.role === "observer"} /><ClientFinance clientId={c.id} /></>}
      users={users}
      stages={stages.map((s) => ({ id: s.id, name: s.name, color: s.color }))}
      sources={sources.map((s) => s.value)}
      clients={clients}
      threads={threads.map((t) => ({ id: t.id, subject: t.subject, lastFrom: t.lastFrom, lastSnippet: t.lastSnippet, lastMessageAt: t.lastMessageAt.toISOString(), unreadCount: t.unreadCount, messageCount: t.messageCount }))}
      mailAccounts={accounts.map((a) => ({ id: a.id, email: a.email }))}
      documents={docs.map((d) => ({ id: d.id, title: d.title, mime: d.mime, size: d.size, hasThumb: d.hasThumb, createdAt: d.createdAt.toISOString(), folderName: d.folderName }))}
      folderId={(await listFolders()).find((f) => f.kind === "client" && f.clientId === c.id)?.id ?? null}
      client={{
        segment: c.segment,
        id: c.id, kind: c.kind, name: c.name, legalName: c.legalName, inn: c.inn, kpp: c.kpp, ogrn: c.ogrn, phone: c.phone, email: c.email,
        website: c.website, address: c.address, description: c.description, status: c.status, source: c.source, tags: c.tags,
        emailDomains: c.emailDomains, ownerId: c.ownerId, ownerName: c.ownerName, createdAt: c.createdAt.toISOString(),
      }}
      contacts={c.contacts.map((x) => ({ id: x.id, name: x.name, position: x.position, phone: x.phone, email: x.email, telegram: x.telegram, note: x.note, isPrimary: x.isPrimary }))}
      deals={c.deals.map(({ deal: d, stageName, stageColor, stageKind }) => ({
        id: d.id, title: d.title, clientId: d.clientId, stageId: d.stageId, amount: d.amount, expectedCloseDate: d.expectedCloseDate, ownerId: d.ownerId,
        description: d.description, stageName, stageColor, stageKind,
      }))}
      tasks={c.tasks.map(({ task: t, assigneeName }) => ({
        id: t.id, title: t.title, description: t.description, dueAt: iso(t.dueAt), dueHasTime: t.dueHasTime, priority: t.priority, status: t.status,
        assigneeId: t.assigneeId, clientId: t.clientId, dealId: t.dealId, recurrence: t.recurrence, isPrivate: t.isPrivate, assigneeName, clientName: c.name,
        flow: flowOf(t, me.id, me.role === "admin"),
      }))}
      notes={c.notes.map(({ note: n, authorName }) => ({ id: n.id, body: n.body, pinned: n.pinned, source: n.source, createdBy: n.createdBy, authorName, createdAt: n.createdAt.toISOString() }))}
      timeline={c.timeline.map(({ activity: a, actorName }) => ({ id: a.id, type: a.type, summary: a.summary, refType: a.refType, refId: a.refId, actorName, createdAt: a.createdAt.toISOString() }))}
    />
  );
}
