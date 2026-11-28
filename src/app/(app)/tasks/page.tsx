import type { Metadata } from "next";
import { ListChecks } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Задачи" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Задачи"
      description={findNavItem("/tasks")!.description}
      icon={ListChecks}
      emptyTitle="Задач нет"
      emptyText="Мои задачи и задачи команды со сроками, привязанные к клиентам и сделкам."
      stage="1"
    />
  );
}
