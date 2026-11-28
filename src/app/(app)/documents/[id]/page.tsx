import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { clientOptions } from "@/server/crm";
import { documentLinks, getDocument, listFolders } from "@/server/documents/queries";
import { docKind } from "@/server/documents/storage";
import { DocumentViewer } from "./document-viewer";

export async function generateMetadata({ params }: PageProps<"/documents/[id]">): Promise<Metadata> {
  const { id } = await params;
  const d = /^[0-9a-f-]{36}$/.test(id) ? await getDocument(id) : null;
  return { title: d?.title ?? "Документ" };
}

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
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
      folders={folders.map((f) => ({ id: f.id, name: f.name }))}
      clients={clients}
      links={links}
    />
  );
}
