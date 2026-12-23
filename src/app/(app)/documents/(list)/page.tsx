import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { DOCS_LIMIT, listDocuments, listFolders, suggestedCount } from "@/server/documents/queries";
import { activeUsers, clientOptions } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { DocumentsView } from "../documents-view";

export const metadata: Metadata = { title: "Документы" };

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  const me = await requireUser();
  const sp = await searchParams;
  const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const filters = { q: s(sp.q), folder: s(sp.folder), kind: s(sp.kind), clientId: s(sp.client) };
  const folders = await listFolders();
  const root = folders.find((f) => f.kind === "clients");
  // The root «Клиенты» shows client folders, not files.
  const atRoot = !!root && filters.folder === root.id && !filters.q;
  const [found, clients, suggested, users] = await Promise.all([
    atRoot ? Promise.resolve([]) : listDocuments(filters), clientOptions(), suggestedCount(), me.role === "admin" ? activeUsers() : Promise.resolve([]),
  ]);
  const docs = found.slice(0, DOCS_LIMIT);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Документы" description="Договоры, счета, сканы, фото и любые файлы — с поиском по тексту"
        actions={<div className="flex flex-wrap gap-4 text-sm font-medium text-primary">
          <Link href="/documents/register">Входящие и оплаты →</Link>
          <Link href="/documents/register?view=review">На согласовании →</Link>
          <Link href="/documents/contracts" className="hover:underline">Договоры и сроки →</Link>
        </div>} />
      <DocumentsView
        docs={docs.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }))}
        folders={folders}
        clients={clients}
        suggested={suggested}
        users={users}
        isAdmin={me.role === "admin"}
        canEdit={me.role !== "observer"}
        more={found.length > DOCS_LIMIT}
        filters={filters}
      />
    </div>
  );
}
