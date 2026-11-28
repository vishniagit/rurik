import type { Metadata } from "next";
import { Handshake } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Сделки" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Сделки"
      description={findNavItem("/deals")!.description}
      icon={Handshake}
      emptyTitle="Сделок пока нет"
      emptyText="Воронка продаж: этапы, суммы и ответственные — канбан-доской и списком."
      stage="1"
    />
  );
}
