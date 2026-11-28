import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getThread } from "@/server/mail/queries";
import { mailListData } from "../data";
import { MailShell } from "../mail-shell";
import { ThreadView } from "./thread-view";
import { clientContext } from "@/server/mail/context";

export async function generateMetadata({ params }: PageProps<"/mail/[id]">): Promise<Metadata> {
  const { id } = await params;
  const t = /^[0-9a-f-]{36}$/.test(id) ? await getThread(id) : null;
  return { title: t?.subject || "Письмо" };
}

export default async function ThreadPage({ params, searchParams }: PageProps<"/mail/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const [d, t] = await Promise.all([mailListData(await searchParams), getThread(id)]);
  if (!t) notFound();
  const ctx = t.clientId ? await clientContext(t.clientId) : null;
  return (
    <MailShell {...d} selectedId={id}>
      <ThreadView
        accounts={d.accounts}
        clients={d.clients}
        context={ctx}
        allowRemote={d.allowRemote}
        thread={{ id: t.id, subject: t.subject, clientId: t.clientId, clientName: t.clientName, accountId: t.accountId, accountEmail: t.accountEmail, unreadCount: t.unreadCount, archived: t.archived }}
        messages={t.messages.map(({ m, senderName }) => ({
          id: m.id, direction: m.direction, fromAddr: m.fromAddr, fromName: m.fromName, to: m.to, cc: m.cc, subject: m.subject,
          date: m.date.toISOString(), textBody: m.textBody, htmlBody: m.htmlBody, attachments: m.attachments, senderName, messageId: m.messageId,
        }))}
      />
    </MailShell>
  );
}
