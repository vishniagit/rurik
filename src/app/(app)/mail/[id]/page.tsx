import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getThread } from "@/server/mail/queries";
import { requireUser } from "@/lib/auth/session";
import { visibleAccountIds } from "@/server/mail/access";
import { mailListData } from "../data";
import { MailShell } from "../mail-shell";
import { ThreadView } from "./thread-view";
import { clientContext } from "@/server/mail/context";
import { activeUsers } from "@/server/crm";
import { followupFor } from "@/server/mail/workflow";

export async function generateMetadata({ params }: PageProps<"/mail/[id]">): Promise<Metadata> {
  const me = await requireUser();
  const { id } = await params;
  const t = /^[0-9a-f-]{36}$/.test(id) ? await getThread(id, await visibleAccountIds(me)) : null;
  return { title: t?.subject || "Письмо" };
}

export default async function ThreadPage({ params, searchParams }: PageProps<"/mail/[id]">) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const d = await mailListData(await searchParams);
  const t = await getThread(id, d.accountIds);
  if (!t) notFound();
  const [ctx, users, followup] = await Promise.all([t.clientId ? clientContext(t.clientId) : null, activeUsers(), followupFor(t.id)]);
  return (
    <MailShell {...d} selectedId={id}>
      <ThreadView
        accounts={d.accounts}
        clients={d.clients}
        context={ctx}
        allowRemote={d.allowRemote}
        users={users}
        followupDue={followup?.dueAt.toISOString() ?? null}
        labels={d.labels}
        thread={{ labels: t.labels, snoozedUntil: t.snoozedUntil && t.snoozedUntil > new Date() ? t.snoozedUntil.toISOString() : null, id: t.id, subject: t.subject, clientId: t.clientId, clientName: t.clientName, accountId: t.accountId, accountEmail: t.accountEmail, unreadCount: t.unreadCount, archived: t.archived, status: t.status, assigneeId: t.assigneeId }}
        messages={t.messages.map(({ m, senderName }) => ({
          id: m.id, direction: m.direction, fromAddr: m.fromAddr, fromName: m.fromName, to: m.to, cc: m.cc, subject: m.subject,
          date: m.date.toISOString(), textBody: m.textBody, htmlBody: m.htmlBody, attachments: m.attachments, senderName, messageId: m.messageId,
        }))}
      />
    </MailShell>
  );
}
