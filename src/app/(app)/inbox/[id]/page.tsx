import { groupPermalink } from "@/lib/telegram/group-intake";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mailMessage } from "@/db/schema";
import { requireUser } from "@/lib/auth/session";
import type { AiSuggestion } from "@/lib/ai/schema";
import { clientOptions } from "@/server/crm";
import { getInboxItem } from "@/server/inbox/queries";
import { mailAccountsForUser } from "@/server/mail/queries";
import { inboxListData } from "../data";
import { InboxShell } from "../inbox-shell";
import { InboxDetail } from "./inbox-detail";
import { clientContext } from "@/server/mail/context";

export const metadata: Metadata = { title: "Разбор" };

export default async function InboxItemPage({ params, searchParams }: PageProps<"/inbox/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await inboxListData(await searchParams);
  const [item, clients, accounts] = await Promise.all([getInboxItem(id, d.accountIds), clientOptions(), mailAccountsForUser(me.id)]);
  if (!item) notFound();
  const [msg] = item.source === "email" && item.sourceRef
    ? await db.select({ threadId: mailMessage.threadId, fromAddr: mailMessage.fromAddr, subject: mailMessage.subject, accountId: mailMessage.accountId }).from(mailMessage).where(eq(mailMessage.id, item.sourceRef))
    : [];
  const ctxId = (item.ai as AiSuggestion | null)?.client?.clientId ?? item.clientId;
  const ctx = ctxId && /^[0-9a-f-]{36}$/.test(ctxId) ? await clientContext(ctxId) : null;
  return (
    <InboxShell {...d} selectedId={id}>
      <InboxDetail
        key={`${item.id}-${item.status}`}
        item={{
          id: item.id, source: item.source, groupUrl:item.source==="telegram"?groupPermalink(item.sourceRef):null, title: item.title, body: item.body, fromLabel: item.fromLabel, status: item.status, aiError: item.aiError,
          clientId: item.clientId, clientName: item.clientName, userName: item.userName, createdAt: item.createdAt.toISOString(), aiModel: item.aiModel,
          ai: item.ai as AiSuggestion | null, docs: item.docs, autoApplied: item.autoApplied,
        }}
        mail={msg ? { threadId: msg.threadId, from: msg.fromAddr, subject: msg.subject, messageId: item.sourceRef!, accountId: msg.accountId } : null}
        clients={clients}
        accounts={accounts.map((a) => ({ id: a.id, email: a.email }))}
        aiReady={d.aiReady}
        context={ctx}
      />
    </InboxShell>
  );
}
