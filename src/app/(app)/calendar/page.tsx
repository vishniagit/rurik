import type { Metadata } from "next";
import { CalendarDays } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Календарь" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Календарь"
      description={findNavItem("/calendar")!.description}
      icon={CalendarDays}
      emptyTitle="Событий нет"
      emptyText="Встречи, звонки и напоминания команды по дням, неделям и месяцам — с уведомлениями в Telegram."
      stage="6"
    />
  );
}
