"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Loader2, Paperclip, PenSquare, RefreshCw, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ComposeDialog } from "@/components/mail/compose";
import { formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";
import { labelChip, labelDot, type MailLabel } from "@/lib/mail/labels";
import { cancelScheduled, syncMailNow } from "@/server/mail/actions";
import { formatDateTime } from "@/lib/format";

type Thread = {
  id: string; subject: string; lastMessageAt: string; messageCount: number; unreadCount: number; lastSnippet: string | null; lastFrom: string | null;
  hasAttachments: boolean; clientId: string | null; clientName: string | null; accountEmail: string; status?: "open" | "closed"; assigneeName?: string | null;
  labels?: string[]; snoozedUntil?: string | null;
};
type Scheduled = { id: string; subject: string; to: string; sendAt: string; status: string; error: string | null };

const BOXES = [["inbox", "Входящие"], ["open", "Открытые"], ["mine", "Мои"], ["unread", "Непрочитанные"], ["snoozed", "Отложенные"], ["sent", "Отправленные"], ["scheduled", "Запланированные"], ["all", "Все"]] as const;

export function MailShell({ threads, accounts, filters, selectedId, children, scheduled = [], labels = [] }: {
  labels?: MailLabel[]; threads: Thread[]; scheduled?: Scheduled[]; accounts: { id: string; email: string }[]; filters: { box?: string; account?: string; q?: string; label?: string };
  selectedId: string | null; children: React.ReactNode; allowRemote?: boolean; clients?: unknown; me?: unknown;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(filters.q ?? "");
  const [compose, setCompose] = useState(false);
  const [pending, start] = useTransition();
  const qs = params.toString();
  const set = (k: string, v?: string) => {
    const p = new URLSearchParams(qs);
    if (!v || (k === "box" && v === "inbox")) p.delete(k); else p.set(k, v);
    start(() => router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false }));
  };
  useEffect(() => {
    const t = setTimeout(() => { if ((filters.q ?? "") !== q) set("q", q.trim() || undefined); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <div className="-mx-4 -mt-5 flex flex-1 sm:-mx-6 lg:-mx-8 lg:-mb-10 lg:h-[calc(100dvh-3.5rem)]">
      <section aria-label="Переписки" className={cn("flex w-full shrink-0 flex-col border-r lg:w-[24rem]", selectedId && "hidden lg:flex")}>
        <div className="grid gap-2 border-b p-3">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">Почта</h1>
            <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Проверить почту" onClick={() => start(async () => { const r = await syncMailNow(); toast.success(r.message ?? ""); setTimeout(() => router.refresh(), 5000); })}>
              {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            </Button>
            <Button size="sm" onClick={() => setCompose(true)} disabled={!accounts.length}><PenSquare />Написать</Button>
          </div>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по письмам" aria-label="Поиск по письмам" className="h-8 pl-8" />
          </div>
          <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {BOXES.map(([v, l]) => (
              <button key={v} type="button" aria-current={(filters.box ?? "inbox") === v ? "page" : undefined} onClick={() => set("box", v)}
                className={cn("shrink-0 rounded-md px-2 py-1 text-xs", (filters.box ?? "inbox") === v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</button>
            ))}
            {accounts.length > 1 ? (
              <Select value={filters.account ?? "all"} onValueChange={(v) => set("account", v === "all" ? undefined : v)}>
                <SelectTrigger aria-label="Ящик" size="sm" className="ml-auto h-7 w-auto text-xs"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все ящики</SelectItem>
                  {accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.email}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : null}
          </div>
          {labels.length ? (
            <div className="flex items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Метки">
              {labels.map((l) => (
                <button key={l.id} type="button" aria-pressed={filters.label === l.id} onClick={() => set("label", filters.label === l.id ? undefined : l.id)}
                  className={cn("inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs", filters.label === l.id ? cn("border-transparent font-medium", labelChip(l.color)) : "text-muted-foreground hover:bg-muted")}>
                  <span className={cn("size-2 rounded-full", labelDot(l.color))} aria-hidden />{l.name}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <ul className={cn("flex-1 overflow-y-auto", pending && "opacity-60")}>
          {filters.box === "scheduled" ? (
            scheduled.length === 0 ? <li className="p-8 text-center text-sm text-muted-foreground">Запланированных писем нет</li> : scheduled.map((o) => (
              <li key={o.id} className="grid gap-0.5 border-b px-3 py-2.5" data-testid="scheduled-mail">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{o.subject || "(без темы)"}</span>
                  <Button variant="ghost" size="sm" className="h-6 px-2 text-xs" disabled={o.status === "sending"} onClick={() => start(async () => { const r = await cancelScheduled(o.id); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); })}>Отменить</Button>
                </div>
                <div className="truncate text-xs text-muted-foreground">Кому: {o.to}</div>
                <div className={cn("text-xs", o.status === "failed" ? "text-destructive" : "text-muted-foreground")}>
                  {o.status === "failed" ? `Ошибка: ${o.error ?? ""}` : o.status === "sending" ? "Отправляется…" : `Уйдёт ${formatDateTime(o.sendAt)}`}
                </div>
              </li>
            ))
          ) : threads.length === 0 ? (
            <li className="p-8 text-center text-sm text-muted-foreground">{accounts.length ? "Писем нет" : "Ящики не подключены"}</li>
          ) : threads.map((t) => (
            <li key={t.id}>
              <Link href={`/mail/${t.id}${qs ? `?${qs}` : ""}`} aria-current={selectedId === t.id ? "page" : undefined} data-testid={`thread-${t.subject}`}
                className={cn("grid gap-0.5 border-b px-3 py-2.5 transition-colors hover:bg-muted/50", selectedId === t.id && "bg-accent/60")}>
                <div className="flex items-center gap-2">
                  {t.unreadCount ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-label="Не прочитано" /> : null}
                  <span className={cn("min-w-0 flex-1 truncate text-sm", t.unreadCount ? "font-semibold" : "font-medium")}>{t.lastFrom ?? "—"}</span>
                  {t.messageCount > 1 ? <span className="text-xs text-muted-foreground tabular">{t.messageCount}</span> : null}
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDue(t.lastMessageAt, true).label}</span>
                </div>
                <div className={cn("truncate text-sm", t.unreadCount ? "text-foreground" : "text-muted-foreground")}>{t.subject}</div>
                {t.labels?.length || t.snoozedUntil ? (
                  <div className="flex flex-wrap gap-1">
                    {labels.filter((l) => t.labels?.includes(l.id)).map((l) => <span key={l.id} className={cn("rounded-md px-1.5 text-[11px]", labelChip(l.color))}>{l.name}</span>)}
                    {filters.box === "snoozed" && t.snoozedUntil ? <span className="text-[11px] text-muted-foreground">вернётся {formatDateTime(t.snoozedUntil)}</span> : null}
                  </div>
                ) : null}
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t.lastSnippet}</span>
                  {t.hasAttachments ? <Paperclip className="size-3 shrink-0 text-muted-foreground" aria-label="Есть вложения" /> : null}
                  {t.status === "closed" ? <span className="shrink-0 text-[11px] text-muted-foreground">закрыта</span> : null}
                  {t.assigneeName ? <span className="max-w-24 shrink-0 truncate text-[11px] text-muted-foreground">→ {t.assigneeName}</span> : null}
                  {t.clientName ? <span className="max-w-32 shrink-0 truncate rounded-md bg-accent px-1.5 text-[11px] text-accent-foreground">{t.clientName}</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Письмо" className={cn("min-w-0 flex-1 overflow-y-auto", !selectedId && "hidden lg:block")}>{children}</section>
      <ComposeDialog open={compose} onOpenChange={setCompose} accounts={accounts} init={{}} />
    </div>
  );
}
