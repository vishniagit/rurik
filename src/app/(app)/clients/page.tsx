import type { Metadata } from "next";
import { Users } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Клиенты" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Клиенты"
      description={findNavItem("/clients")!.description}
      icon={Users}
      emptyTitle="Клиентов пока нет"
      emptyText="Здесь будет база клиентов: карточки с реквизитами, контактами, сделками, задачами и всей историей работы."
      stage="1"
    />
  );
}
