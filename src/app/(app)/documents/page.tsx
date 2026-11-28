import type { Metadata } from "next";
import { FolderOpen } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Документы" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Документы"
      description={findNavItem("/documents")!.description}
      icon={FolderOpen}
      emptyTitle="Документов пока нет"
      emptyText="Договоры, счета, сканы, фото и любые файлы — с просмотром, версиями и поиском по тексту."
      stage="2"
    />
  );
}
