"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowLeft, Building2, CheckCircle2, CircleDot, FileText, Loader2, Paperclip, Send, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ClientPicker } from "@/components/crm/client-picker";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { linkChatClient, markChatRead, sendChatMessage, setChatState } from "@/server/clientbot/actions";

type Msg = { id: string; direction: "in" | "out"; text: string; documentId: string | null; docTitle: string | null; senderName: string | null; at: string };
type Chat = { id: string; name: string; tgUsername: string | null; phone: string | null; clientId: string | null; clientName: string | null; assigneeId: string | null; status: "open" | "closed"; unread: number; blocked: boolean };

export function ChatView({ chat, messages, users, clients, readOnly }: { chat: Chat; messages: Msg[]; users: { id: string; name: string }[]; clients: { id: string; name: string }[]; readOnly: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [linking, setLinking] = useState(false);
  const [uploading, setUploading] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);
  useEffect(() => {
    if (chat.unread > 0) void markChatRead(chat.id);
  }, [chat.id, chat.unread]);
  useEffect(() => {
    const t = setInterval(() => router.refresh(), 15_000);
    return () => clearInterval(t);
  }, [router]);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); if (r.message || r.error) (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const send = (documentId?: string) => start(async () => {
    const r = await sendChatMessage(chat.id, text.current?.value ?? "", documentId ?? null);
    if (!r.ok) return void toast.error(r.error);
    if (text.current) text.current.value = "";
    router.refresh();
  });
  const assignee = users.find((u) => u.id === chat.assigneeId);

  return (
    <div className="flex h-full flex-col">
      <header className="grid gap-2 border-b p-4">
        <Link href="/chats" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:hidden"><ArrowLeft className="size-4" />Чаты</Link>
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-semibold">{chat.name}</h2>
          {chat.tgUsername ? <a href={`https://t.me/${chat.tgUsername}`} target="_blank" rel="noreferrer" className="text-sm text-primary hover:underline">@{chat.tgUsername}</a> : null}
          {chat.phone ? <span className="text-sm text-muted-foreground tabular">{chat.phone}</span> : null}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {chat.clientId && !linking ? (
            <Link href={`/clients/${chat.clientId}`} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:underline"><Building2 className="size-3.5" />{chat.clientName}</Link>
          ) : null}
          {!readOnly ? (
            linking ? (
              <div className="w-72"><ClientPicker optional options={clients} defaultValue={chat.clientId} label="Клиент" onChange={(id) => { setLinking(false); run(() => linkChatClient(chat.id, id || null)); }} /></div>
            ) : <Button variant="ghost" size="sm" onClick={() => setLinking(true)}><Building2 />{chat.clientId ? "Другой клиент" : "Привязать к клиенту"}</Button>
          ) : null}
          {!readOnly ? (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" aria-label={`Ответственный: ${assignee?.name ?? "не назначен"}`}><UserRound />{assignee?.name ?? "Ответственный"}</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Кто ведёт чат</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={chat.assigneeId ?? ""} onValueChange={(v) => run(() => setChatState(chat.id, { assigneeId: v || null }))}>
                    <DropdownMenuRadioItem value="">Не назначен</DropdownMenuRadioItem>
                    {users.map((u) => <DropdownMenuRadioItem key={u.id} value={u.id}>{u.name}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
              {chat.status === "open"
                ? <Button variant="outline" size="sm" onClick={() => run(() => setChatState(chat.id, { status: "closed" }))}><CheckCircle2 />Закрыть</Button>
                : <Button variant="outline" size="sm" onClick={() => run(() => setChatState(chat.id, { status: "open" }))}><CircleDot />Открыть</Button>}
            </>
          ) : null}
        </div>
      </header>
      <div className="flex-1 space-y-2 overflow-y-auto p-4" aria-live="polite">
        {messages.map((m) => (
          <div key={m.id} className={cn("flex", m.direction === "out" ? "justify-end" : "justify-start")} data-testid={`chatmsg-${m.direction}`}>
            <div className={cn("max-w-[min(100%,36rem)] rounded-2xl px-3.5 py-2 text-sm", m.direction === "out" ? "bg-primary text-primary-foreground" : "border bg-card")}>
              {m.documentId ? <Link href={`/documents/${m.documentId}`} className="mb-1 flex items-center gap-1.5 underline-offset-2 hover:underline"><FileText className="size-4" />{m.docTitle ?? "Файл"}</Link> : null}
              {m.text ? <p className="whitespace-pre-wrap">{m.text}</p> : null}
              <p className={cn("mt-0.5 text-[11px]", m.direction === "out" ? "text-primary-foreground/70" : "text-muted-foreground")}>{m.direction === "out" && m.senderName ? `${m.senderName} · ` : ""}{formatDateTime(m.at)}</p>
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>
      {!readOnly ? (
        <form className="flex items-end gap-2 border-t p-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <label className="inline-flex size-9 cursor-pointer items-center justify-center rounded-md hover:bg-muted" aria-label="Отправить файл">
            {uploading ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}
            <input type="file" className="sr-only" disabled={uploading || chat.blocked} onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              setUploading(true);
              const p = new URLSearchParams({ filename: f.name });
              if (chat.clientId) p.set("clientId", chat.clientId);
              const r = await fetch(`/api/documents/upload?${p}`, { method: "POST", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
              const j = await r.json().catch(() => ({}));
              setUploading(false);
              if (!r.ok) return void toast.error(j.error ?? "Файл не загрузился");
              send(j.id);
            }} />
          </label>
          <Textarea ref={text} rows={1} placeholder={chat.blocked ? "Клиент остановил бота — сообщения не доходят" : "Ответ клиенту в Telegram"} aria-label="Ответ клиенту" disabled={chat.blocked}
            className="min-h-10 resize-none" onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }} />
          <Button type="submit" size="icon" disabled={pending || chat.blocked} aria-label="Отправить">{pending ? <Loader2 className="animate-spin" /> : <Send />}</Button>
        </form>
      ) : null}
    </div>
  );
}
