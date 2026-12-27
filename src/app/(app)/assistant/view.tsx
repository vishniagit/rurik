"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ListChecks, Loader2, Mail, MessageCircleQuestion, MessageSquareText, Plus, Send, Sparkles, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { ComposeForm } from "@/components/mail/compose";
import { TimeAgo } from "@/components/app/time-ago";
import { cn } from "@/lib/utils";
import type { AssistantMessage, AssistantProposal } from "@/db/schema";
import { deleteChat, resolveProposal } from "@/server/assistant/actions";
import { RichText } from "./rich-text";

const EXAMPLES = [
  "Что у меня на сегодня?",
  "Какие счета просрочены и кто должен больше всех?",
  "Какие сделки без движения больше двух недель?",
  "Найди договор аренды и скажи, когда он заканчивается",
];

export function AssistantView({ ready, local, paused, isAdmin, chats, chat, accounts }: {
  paused?: boolean;
  local?: boolean;
  ready: boolean; isAdmin: boolean; chats: { id: string; title: string; updatedAt: string }[];
  chat: { id: string; messages: AssistantMessage[] } | null; accounts: { id: string; email: string }[];
}) {
  const router = useRouter();
  const [chatId, setChatId] = useState(chat?.id ?? null);
  const [messages, setMessages] = useState<AssistantMessage[]>(chat?.messages ?? []);
  const [statuses, setStatuses] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Extract<AssistantProposal, { type: "email" }> | null>(null);
  const [, start] = useTransition();
  const input = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  // Block body: newer browsers return a Promise from scrollIntoView, which must not become the effect's cleanup.
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, statuses]);

  async function ask(text: string) {
    const q = text.trim();
    if (!q || busy) return;
    setBusy(true);
    setStatuses([]);
    setMessages((m) => [...m, { role: "user", text: q, at: new Date().toISOString() }]);
    if (input.current) input.current.value = "";
    try {
      const res = await fetch("/api/assistant", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chatId, message: q }) });
      if (!res.ok || !res.body) throw new Error(res.status === 401 ? "Сессия истекла — войдите снова" : `Ошибка ${res.status}`);
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const event = /^event: (.+)$/m.exec(chunk)?.[1];
          const data = /^data: (.+)$/m.exec(chunk)?.[1];
          if (!event || !data) continue;
          const payload = JSON.parse(data);
          if (event === "status") setStatuses((s) => [...s, payload.label]);
          if (event === "error") toast.error(payload.message);
          if (event === "answer") {
            setChatId(payload.chatId);
            setMessages((m) => [...m, { role: "assistant", text: payload.answer, at: new Date().toISOString(), proposals: payload.proposals?.length ? payload.proposals : undefined, tools: payload.tools }]);
            if (!chatId) window.history.replaceState(null, "", `/assistant?chat=${payload.chatId}`);
          }
        }
      }
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      setStatuses([]);
      router.refresh();
    }
  }

  const resolve = (p: AssistantProposal, accept: boolean) => {
    if (!chatId) return;
    if (accept && p.type === "email") setDraft(p);
    start(async () => {
      const r = await resolveProposal(chatId, p.id, accept);
      (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
      if (r.ok) setMessages((ms) => ms.map((m) => (m.proposals ? { ...m, proposals: m.proposals.map((x) => (x.id === p.id ? { ...x, status: accept ? "done" : "dismissed" } : x)) as AssistantProposal[] } : m)));
    });
  };

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 lg:grid-cols-[15rem_1fr]">
      <aside className="hidden content-start gap-1 lg:grid" aria-label="Диалоги">
        <Button variant="outline" className="mb-2 justify-start" asChild><Link href="/assistant"><Plus />Новый диалог</Link></Button>
        {chats.map((c) => (
          <div key={c.id} className={cn("group flex items-center rounded-lg", c.id === chatId ? "bg-accent text-accent-foreground" : "hover:bg-muted")}>
            <Link href={`/assistant?chat=${c.id}`} className="min-w-0 flex-1 truncate px-2.5 py-1.5 text-sm" aria-current={c.id === chatId ? "page" : undefined}>{c.title}</Link>
            <Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Удалить диалог «${c.title}»`}
              onClick={() => start(async () => { await deleteChat(c.id); if (c.id === chatId) router.push("/assistant"); else router.refresh(); })}>
              <Trash2 />
            </Button>
          </div>
        ))}
      </aside>
      <section className="flex min-h-[calc(100dvh-10rem)] flex-col gap-4">
        <div className="flex items-center gap-2">
          <MessageCircleQuestion className="size-6 text-primary" />
          <h1 className="text-xl font-semibold tracking-tight">Помощник</h1>
          <Button variant="outline" size="sm" asChild><Link href="/day">Мой день</Link></Button>
          <span className="text-sm text-muted-foreground">{local?"Локальная модель · Для диктовки и действий откройте «Мой день»":"спросите о клиентах, сделках, счетах и документах"}</span>
          {chatId ? <Button variant="ghost" size="sm" className="ml-auto lg:hidden" asChild><Link href="/assistant"><Plus />Новый</Link></Button> : null}
        </div>
        {paused ? (
          <Card><CardContent className="text-sm">
            Языковая модель временно отключена. История бесед доступна для чтения.
          </CardContent></Card>
        ) : !ready ? (
          <Card><CardContent className="text-sm">
            Помощнику нужен ключ Claude{isAdmin ? <>: <Link href="/settings/integrations" className="font-medium text-primary underline">Настройки → Ключи и домен</Link></> : " — попросите администратора добавить его"}.
          </CardContent></Card>
        ) : null}
        <div className="flex flex-1 flex-col gap-4" aria-live="polite">
          {messages.length === 0 ? (
            <div className="grid gap-2 py-6 sm:grid-cols-2">
              {(local ? ["Что у меня на сегодня?", "Предложи порядок выполнения задач", "Какие встречи запланированы?", "Подведи итоги дня"] : EXAMPLES).map((e) => (
                <button key={e} type="button" disabled={!ready || busy} onClick={() => void ask(e)} className="rounded-xl border bg-card p-3 text-left text-sm hover:bg-muted disabled:opacity-60">
                  <Sparkles className="mb-1 size-4 text-primary" aria-hidden />{e}
                </button>
              ))}
            </div>
          ) : messages.map((m, i) => (
            <div key={i} className={cn("flex", m.role === "user" ? "justify-end" : "justify-start")} data-testid={`msg-${m.role}`}>
              <div className={cn("max-w-[min(100%,44rem)] rounded-2xl px-4 py-3", m.role === "user" ? "bg-primary text-primary-foreground" : "border bg-card")}>
                {m.role === "user" ? <p className="text-sm whitespace-pre-wrap">{m.text}</p> : <RichText text={m.text} />}
                {m.tools?.length ? <p className="mt-2 text-xs text-muted-foreground">{m.tools.join(" · ")}</p> : null}
                {m.proposals?.map((p) => (
                  <div key={p.id} className="mt-3 rounded-xl border bg-background p-3 text-sm" data-testid="proposal">
                    <div className="flex items-center gap-2 font-medium">
                      {p.type === "task" ? <ListChecks className="size-4" /> : p.type === "note" ? <MessageSquareText className="size-4" /> : <Mail className="size-4" />}
                      {p.type === "task" ? `Задача: ${p.title}` : p.type === "note" ? "Заметка в карточку" : `Письмо: ${p.subject}`}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap text-muted-foreground">
                      {p.type === "task" ? [p.details, p.dueDate ? `Срок: ${p.dueDate.split("-").reverse().join(".")}` : null].filter(Boolean).join("\n") : p.type === "note" ? p.text : `Кому: ${p.to}\n${p.body.slice(0, 300)}`}
                    </p>
                    {p.status === "pending" ? (
                      <div className="mt-2 flex gap-2">
                        <Button size="sm" onClick={() => resolve(p, true)}><Check />{p.type === "task" ? "Создать" : p.type === "note" ? "Добавить" : "Открыть черновик"}</Button>
                        <Button size="sm" variant="ghost" onClick={() => resolve(p, false)}><X />Не надо</Button>
                      </div>
                    ) : <p className="mt-2 text-xs text-muted-foreground">{p.status === "done" ? "✓ Выполнено" : "Отклонено"}</p>}
                  </div>
                ))}
                <p className={cn("mt-1 text-[11px]", m.role === "user" ? "text-primary-foreground/70" : "text-muted-foreground")}><TimeAgo date={m.at} /></p>
              </div>
            </div>
          ))}
          {busy ? (
            <div className="flex items-start gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="mt-0.5 size-4 animate-spin" />
              <span>{statuses.length ? `${statuses.at(-1)}…` : "Думаю…"}</span>
            </div>
          ) : null}
          <div ref={bottom} />
        </div>
        <form className="sticky bottom-24 flex gap-2 rounded-2xl border bg-background p-2 shadow-sm lg:bottom-4" onSubmit={(e) => { e.preventDefault(); void ask(input.current?.value ?? ""); }}>
          <Textarea ref={input} rows={1} placeholder="Например: что с ООО «Ромашка»?" aria-label="Вопрос помощнику" disabled={!ready} className="min-h-10 resize-none border-0 shadow-none focus-visible:ring-0"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(e.currentTarget.value); } }} />
          <Button type="submit" size="icon" disabled={!ready || busy} aria-label="Спросить">{busy ? <Loader2 className="animate-spin" /> : <Send />}</Button>
        </form>
      </section>
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Черновик письма</DialogTitle><DialogDescription>Проверьте и отправьте</DialogDescription></DialogHeader>
          {draft ? <ComposeForm accounts={accounts} init={{ to: draft.to, subject: draft.subject, text: draft.body, clientId: draft.clientId }} onSent={() => setDraft(null)} /> : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
