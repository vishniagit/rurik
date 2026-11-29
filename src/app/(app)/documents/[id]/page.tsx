import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { clientOptions } from "@/server/crm";
import { documentLinks, getDocument, listFolders } from "@/server/documents/queries";
import { docKind } from "@/server/documents/storage";
import { DocumentViewer } from "./document-viewer";
import { documentInScope } from "@/server/scope";
import { ContractCard } from "@/components/documents/contract-card";
import { FilingCard } from "@/components/documents/filing-card";
import { looksLikeContract } from "@/server/documents/contracts";
import { todayMsk } from "@/server/billing/service";

export async function generateMetadata({ params }: PageProps<"/documents/[id]">): Promise<Metadata> {
  const me = await requireUser();
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) && (await documentInScope(me, id)) ? await getDocument(id) : null;
  return { title: d?.title ?? "Документ" };
}

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await documentInScope(me, id))) notFound();
  const d = await getDocument(id);
  if (!d) notFound();
  const [folders, clients, links] = await Promise.all([listFolders(), clientOptions(), documentLinks(d.id, d.sourceRef, d.dealId)]);
  return (
    <DocumentViewer
      doc={{
        id: d.id, title: d.title, mime: d.mime, size: d.size, version: d.version, kind: docKind(d.mime, d.versions[0]?.version.filename ?? d.title),
        hasPreview: !!d.hasPreview, textStatus: d.textStatus, textContent: d.textContent, folderId: d.folderId, clientId: d.clientId, clientName: d.clientName,
        tags: d.tags, pages: d.pages, source: d.source, createdAt: d.createdAt.toISOString(), authorName: d.authorName,
      }}
      versions={d.versions.map(({ version: v, authorName }) => ({ version: v.version, filename: v.filename, size: v.size, createdAt: v.createdAt.toISOString(), authorName }))}
      folders={folders.filter((f) => f.kind !== "clients").map((f) => {
        const parent = folders.find((x) => x.id === f.parentId && x.kind !== "clients");
        return { id: f.id, name: parent ? `${parent.name} / ${f.name}` : f.name };
      })}
      clients={clients}
      links={links}
      filing={<FilingCard docId={d.id} summary={d.summary} linkedBy={d.linkedBy} linkReason={d.linkReason} suggestedName={d.suggestedName} hasClient={!!d.clientId} canEdit={me.role !== "observer"} />}
      contract={<ContractCard docId={d.id} terms={d.contract} maybeContract={looksLikeContract(d.title, d.textContent)}
        daysLeft={d.contractEnd ? Math.round((new Date(`${d.contractEnd}T12:00:00Z`).getTime() - new Date(`${todayMsk()}T12:00:00Z`).getTime()) / 86_400_000) : null} />}
    />
  );
}
