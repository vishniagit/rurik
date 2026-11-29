"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Archive, ArrowLeft, Building2, CalendarPlus, ChevronDown, Forward, MailOpen, Paperclip, Reply } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ClientPicker } from "@/components/crm/client-picker";
import { formatSize } from "@/components/documents/doc-icon";
import { EmailBody } from "@/components/mail/email-body";
import { ComposeForm, type ComposeInit } from "@/components/mail/compose";
import { ThreadWorkflow } from "@/components/mail/thread-workflow";
import { UserAvatar } from "@/components/app/user-avatar";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { archiveThread, markThreadRead, setThreadClient } from "@/server/mail/actions";
import { importIcsDocument } from "@/server/calendar/actions";
import type { ClientContext } from "@/server/mail/context";
import { StageDot } from "@/components/crm/badges";
import { formatMoney } from "@/lib/crm/constants";
import { formatDue } from "@/lib/format";
import type { MailLabel } from "@/lib/mail/labels";

type Addr = { name?: string; address: string };
type Msg = {
  id: string; direction: "in" | "out"; fromAddr: string | null; fromName: string | null; to: Addr[]; cc: Addr[]; subject: string; date: string;
  textBody: string | null; htmlBody: string | null; attachments: { filename: string; size: number; mime: string; documentId?: string | null }[];
  senderName: string | null; messageId: string | null;
};

const fmtAddr = (a: Addr[]) => a.map((x) => (x.name ? `${x.name} <${x.address}>` : x.address)).join(", ");

export function ThreadView({ thread, messages, accounts, clients, allowRemote, context, users, followupDue, labels }: {
  labels: MailLabel[];
  thread: { labels: string[]; snoozedUntil: string | null; id: string; subject: string; clientId: string | null; clientName: string | null; accountId: string; accountEmail: string; unreadCount: number; archived: boolean; status: "open" | "closed"; assigneeId: string | null };
  users: { id: string; name: string }[]; followupDue: string | null;
  messages: Msg[]; accounts: { id: string; email: string }[]; clients: { id: string; name: string }[]; allowRemote: boolean; context: ClientContext | null;
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [open, setOpen] = useState<Set<string>>(() => new Set([messages.at(-1)?.id ?? ""]));
  const [compose, setCompose] = useState<ComposeInit | null>(null);
  const [linking, setLinking] = useState(false);

  useEffect(() => {
    if (thread.unreadCount > 0) void markThreadRead(thread.id).then(() => router.refresh());
  }, [thread.id, thread.unreadCount, router]);

  const last = messages.at(-1);
  const lastIncoming = [...messages].reverse().find((m) => m.direction === "in") ?? last;
  const quote = (m: Msg) => `\n\n${formatDateTime(m.date)}, ${m.fromName || m.fromAddr} пишет:\n${(m.textBody ?? "").split("\n").map((l) => `> ${l}`).join("\n")}`;
  const reply = (m: Msg, all = false) => setCompose({
    replyTo: m.id, clientId: thread.clientId, accountId: thread.accountId,
    to: m.direction === "in" ? m.fromAddr ?? "" : m.to.map((x) => x.address).join(", "),
    cc: all ? m.cc.map((x) => x.address).filter((a) => a !== thread.accountEmail).join(", ") : "",
    subject: /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`,
    text: quote(m),
  });
  const forward = (m: Msg) => setCompose({
    clientId: thread.clientId, accountId: thread.accountId, to: "",
    subject: /^fwd?:/i.test(m.subject) ? m.subject : `Fwd: ${m.subject}`,
    text: `\n\n---------- Пересланное письмо ----------\nОт: ${m.fromName ?? ""} <${m.fromAddr}>\nДата: ${formatDateTime(m.date)}\nТема: ${m.subject}\nКому: ${fmtAddr(m.to)}\n\n${m.textBody ?? ""}`,
  });

  return (
    <article className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/mail" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:hidden"><ArrowLeft className="size-4" />Почта</Link>
      <header className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{thread.subject || "(без темы)"}</h2>
        <ThreadWorkflow labels={labels} threadLabels={thread.labels} snoozedUntil={thread.snoozedUntil} threadId={thread.id} status={thread.status} assigneeId={thread.assigneeId} users={users} followupDue={followupDue} composing={!!compose} />
        <div className="flex flex-wrap items-center gap-2">
          {thread.clientId && !linking ? (
            <Link href={`/clients/${thread.clientId}`} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:underline">
              <Building2 className="size-3.5" />{thread.clientName}
            </Link>
          ) : null}
          {linking ? (
            <div className="w-72"><ClientPicker optional options={clients} defaultValue={thread.clientId} label="Клиент" onChange={(id) => start(async () => { const r = await setThreadClient(thread.id, id || null); toast.success(r.message ?? ""); setLinking(false); router.refresh(); })} /></div>
          ) : (
            <Button variant="ghost" size="sm" onClick={() => setLinking(true)}><Building2 />{thread.clientId ? "Изменить клиента" : "Привязать к клиенту"}</Button>
          )}
          <div className="ml-auto flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => start(async () => { await markThreadRead(thread.id, false); router.push("/mail"); })}><MailOpen />Непрочитано</Button>
            <Button variant="ghost" size="sm" onClick={() => start(async () => { const r = await archiveThread(thread.id, !thread.archived); toast.success(r.message ?? ""); router.push("/mail"); })}><Archive />{thread.archived ? "Из архива" : "В архив"}</Button>
          </div>
        </div>
      </header>

      {context && (context.deals.length || context.tasks.length) ? (
        <section aria-label="Контекст клиента" className="grid gap-2 rounded-2xl border bg-muted/30 p-3 text-sm sm:grid-cols-2">
          <div className="grid content-start gap-1">
            <span className="text-xs font-medium text-muted-foreground">Открытые сделки</span>
            {context.deals.length ? context.deals.map((d) => (
              <Link key={d.id} href={`/deals/${d.id}`} className="flex items-center gap-2 hover:underline"><StageDot color={d.color} /><span className="truncate">{d.title}</span><span className="ml-auto shrink-0 text-xs text-muted-foreground tabular">{formatMoney(d.amount)}</span></Link>
            )) : <span className="text-muted-foreground">нет</span>}
          </div>
          <div className="grid content-start gap-1">
            <span className="text-xs font-medium text-muted-foreground">Задачи по клиенту</span>
            {context.tasks.length ? context.tasks.map((t) => (
              <Link key={t.id} href={`/clients/${context.id}`} className="flex items-center gap-2 hover:underline"><span className="truncate">{t.title}</span>{t.dueAt ? <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatDue(t.dueAt, false).label}</span> : null}</Link>
            )) : <span className="text-muted-foreground">нет</span>}
          </div>
        </section>
      ) : null}

      <ol className="grid gap-3">
        {messages.map((m) => {
          const expanded = open.has(m.id);
          return (
            <li key={m.id} className="rounded-2xl border bg-card">
              <button type="button" onClick={() => setOpen((s) => { const n = new Set(s); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}
                className="flex w-full items-start gap-3 p-3 text-left" aria-expanded={expanded}>
                <UserAvatar name={m.fromName || m.fromAddr || "?"} className="size-8 rounded-full" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">{m.direction === "out" ? `Вы${m.senderName ? ` (${m.senderName})` : ""}` : m.fromName || m.fromAddr}</span>
                    {m.direction === "in" && m.fromName ? <span className="hidden truncate text-xs text-muted-foreground sm:inline">{m.fromAddr}</span> : null}
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">{formatDateTime(m.date)}</span>
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {expanded ? `Кому: ${fmtAddr(m.to)}${m.cc.length ? ` · Копия: ${fmtAddr(m.cc)}` : ""}` : (m.textBody ?? "").replace(/\s+/g, " ").slice(0, 140)}
                  </div>
                </div>
                <ChevronDown className={cn("mt-1 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")} />
              </button>
              {expanded ? (
                <div className="grid gap-3 px-3 pb-3">
                  <EmailBody html={m.htmlBody} text={m.textBody} allowRemote={allowRemote} />
                  {m.attachments.length ? (
                    <div className="flex flex-wrap gap-2">
                      {m.attachments.map((a, i) => a.documentId && (a.mime === "text/calendar" || /\.ics$/i.test(a.filename)) ? (
                        <Button key={i} variant="outline" size="sm" onClick={() => start(async () => { const r = await importIcsDocument(a.documentId!, thread.clientId); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
                          <CalendarPlus />Добавить в календарь
                        </Button>
                      ) : a.documentId ? (
                        <Link key={i} href={`/documents/${a.documentId}`} className="inline-flex max-w-64 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs hover:bg-muted">
                          <Paperclip className="size-3.5 shrink-0" /><span className="truncate">{a.filename}</span><span className="text-muted-foreground">{formatSize(a.size)}</span>
                        </Link>
                      ) : (
                        <span key={i} className="inline-flex max-w-64 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs text-muted-foreground" title="Не сохранено в документы">
                          <Paperclip className="size-3.5 shrink-0" /><span className="truncate">{a.filename}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                  <div className="flex gap-1">
                    <Button variant="outline" size="sm" onClick={() => reply(m)}><Reply />Ответить</Button>
                    {m.cc.length || m.to.length > 1 ? <Button variant="ghost" size="sm" onClick={() => reply(m, true)}>Ответить всем</Button> : null}
                    <Button variant="ghost" size="sm" onClick={() => forward(m)}><Forward />Переслать</Button>
                  </div>
                </div>
              ) : null}
            </li>
          );
        })}
      </ol>

      {compose ? (
        <div className="rounded-2xl border bg-card p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="text-sm font-medium">{compose.replyTo ? "Ответ" : "Пересылка"}</span>
            <Button variant="ghost" size="sm" onClick={() => setCompose(null)}>Отмена</Button>
          </div>
          <ComposeForm key={JSON.stringify(compose)} compact accounts={accounts} init={compose} onSent={() => setCompose(null)} />
        </div>
      ) : lastIncoming ? (
        <Button variant="outline" className="w-fit" onClick={() => reply(lastIncoming)}><Reply />Ответить</Button>
      ) : null}
    </article>
  );
}
