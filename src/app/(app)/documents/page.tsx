import Link from "next/link";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { listDocuments, listFolders } from "@/server/documents/queries";
import { clientOptions } from "@/server/crm";
import { PageHeader } from "@/components/app/page-header";
import { DocumentsView } from "./documents-view";

export const metadata: Metadata = { title: "Документы" };

export default async function DocumentsPage({ searchParams }: PageProps<"/documents">) {
  await requireUser();
  const sp = await searchParams;
  const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const filters = { q: s(sp.q), folder: s(sp.folder), kind: s(sp.kind), clientId: s(sp.client) };
  const [docs, folders, clients] = await Promise.all([listDocuments(filters), listFolders(), clientOptions()]);
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <PageHeader title="Документы" description="Договоры, счета, сканы, фото и любые файлы — с поиском по тексту"
        actions={<Link href="/documents/contracts" className="text-sm text-primary hover:underline">Договоры и сроки →</Link>} />
      <DocumentsView
        docs={docs.map((d) => ({ ...d, createdAt: d.createdAt.toISOString() }))}
        folders={folders}
        clients={clients}
        filters={filters}
      />
    </div>
  );
}
