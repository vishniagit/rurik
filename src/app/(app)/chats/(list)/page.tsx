import type { Metadata } from "next";
import { chatListData } from "../data";
import { ChatsShell, NoChat } from "../chats-shell";

export const metadata: Metadata = { title: "Чаты" };

export default async function ChatsPage({ searchParams }: PageProps<"/chats">) {
  const d = await chatListData(await searchParams);
  return (
    <ChatsShell chats={d.chats} box={d.box} selectedId={null} configured={d.configured} botUsername={d.botUsername} isAdmin={d.me.role === "admin"}>
      <NoChat />
    </ChatsShell>
  );
}
