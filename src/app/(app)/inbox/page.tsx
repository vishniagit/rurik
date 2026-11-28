import type { Metadata } from "next";
import { Inbox } from "lucide-react";
import { inboxListData } from "./data";
import { InboxShell } from "./inbox-shell";

export const metadata: Metadata = { title: "Входящие" };

export default async function InboxPage({ searchParams }: PageProps<"/inbox">) {
  const d = await inboxListData(await searchParams);
  return (
    <InboxShell {...d} selectedId={null}>
      <div className="hidden h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-muted-foreground lg:flex">
        <Inbox className="size-10 opacity-40" />
        <p className="max-w-sm">Выберите элемент слева. Сюда попадают новые письма, сообщения из Telegram-бота и всё, что вы добавите вручную, — Claude предложит клиента и действия.</p>
      </div>
    </InboxShell>
  );
}
