import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import { SectionPlaceholder } from "@/components/app/section-placeholder";
import { findNavItem } from "@/config/nav";

export const metadata: Metadata = { title: "Входящие" };

export default function Page() {
  return (
    <SectionPlaceholder
      title="Входящие"
      description={findNavItem("/inbox")!.description}
      icon={Inbox}
      emptyTitle="Всё разобрано"
      emptyText="Сюда будут попадать новые письма, сообщения из Telegram-бота и загруженные файлы с подсказками AI: к какому клиенту относится и что сделать."
      stage="4"
    />
  );
}
