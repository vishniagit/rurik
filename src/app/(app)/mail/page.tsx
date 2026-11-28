import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Почта" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Почта"
      description={findNavItem("/mail")!.description}
      icon={Mail}
      emptyTitle="Почта не подключена"
      emptyText="Подключите рабочие ящики по IMAP/SMTP — письма появятся здесь и автоматически привяжутся к клиентам."
      stage="3"
    />
  );
}
