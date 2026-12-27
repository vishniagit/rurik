import type { Metadata } from "next";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { getChat, listChats } from "@/server/assistant/core";
import { mailAccountsForUser } from "@/server/mail/queries";
import { AssistantView } from "./view";
import { localEnabled, localPaused } from "@/server/assistant/local-model";

export const metadata: Metadata = { title: "Помощник" };

export default async function AssistantPage({ searchParams }: PageProps<"/assistant">) {
  const me = await requireUser();
  const sp = await searchParams;
  const chatId = typeof sp.chat === "string" && /^[0-9a-f-]{36}$/.test(sp.chat) ? sp.chat : null;
  const [chats, chat, ai, accounts] = await Promise.all([listChats(me.id), chatId ? getChat(me.id, chatId) : null, getSetting("ai"), mailAccountsForUser(me.id)]);
  const ready = !!ai.secret.apiKey && ai.value.enabled && ai.value.assistantEnabled;
  return (
    <AssistantView
      key={chat?.id ?? "new"}
      paused={localPaused()}
      ready={!localPaused() && (ready || localEnabled())} local={localEnabled()} isAdmin={me.role === "admin"}
      chats={chats.map((c) => ({ id: c.id, title: c.title, updatedAt: c.updatedAt.toISOString() }))}
      chat={chat ? { id: chat.id, messages: chat.messages } : null}
      accounts={accounts.map((a) => ({ id: a.id, email: a.email }))}
    />
  );
}
