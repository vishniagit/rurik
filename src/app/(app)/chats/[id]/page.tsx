import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { activeUsers, clientOptions } from "@/server/crm";
import { getChat } from "@/server/clientbot/queries";
import { chatListData } from "../data";
import { ChatsShell } from "../chats-shell";
import { ChatView } from "./chat-view";

export const metadata: Metadata = { title: "Чат" };

export default async function ChatPage({ params, searchParams }: PageProps<"/chats/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await chatListData(await searchParams);
  const chat = await getChat(id, d.scopeOwner);
  if (!chat) notFound();
  const [users, clients] = await Promise.all([activeUsers(), clientOptions()]);
  return (
    <ChatsShell chats={d.chats} box={d.box} selectedId={id} configured={d.configured} botUsername={d.botUsername} isAdmin={d.me.role === "admin"}>
      <ChatView
        users={users} clients={clients} readOnly={d.me.role === "observer"}
        chat={{
          id: chat.id, name: chat.name, tgUsername: chat.tgUsername, phone: chat.phone, clientId: chat.clientId, clientName: chat.clientName,
          assigneeId: chat.assigneeId, status: chat.status, unread: chat.unread, blocked: chat.blocked,
        }}
        messages={chat.messages.map(({ m, senderName, docTitle }) => ({ id: m.id, direction: m.direction, text: m.text, documentId: m.documentId, docTitle, senderName, at: m.createdAt.toISOString() }))}
      />
    </ChatsShell>
  );
}
