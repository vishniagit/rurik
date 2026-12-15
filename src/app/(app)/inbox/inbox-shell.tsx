"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Bot, CheckCheck, FileText, Loader2, Mail, Paperclip, PenLine, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { appendTo, VoiceButton } from "@/components/voice-input";
import { CATEGORY_LABELS } from "@/lib/ai/schema";
import { formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";
import { acceptConfident, addManualItem } from "@/server/inbox/actions";

type Item = {
  id: string; source: "email" | "telegram" | "manual" | "document"; title: string; fromLabel: string | null; status: string; createdAt: string;
  clientName: string | null; autoApplied: boolean; userName: string | null; snippet: string; docs: number;
  ai: { summary?: string; category?: string; urgency?: string; client?: { match: string; confidence: number } } | null;
};

export const SOURCE_ICON = { email: Mail, telegram: Bot, manual: PenLine, document: FileText } as const;
const VIEWS = [["new", "Новые"], ["done", "Разобрано"], ["dismissed", "Отклонено"]] as const;

export function StatusChip({ status, autoApplied }: { status: string; autoApplied?: boolean }) {
  const map: Record<string, [string, string]> = {
    new: ["Новое", "text-muted-foreground"],
    analyzing: ["AI разбирает…", "text-primary"],
    suggested: ["Есть предложение", "text-primary"],
    error: ["Ошибка AI", "text-destructive"],
    done: [autoApplied ? "Разобрано автоматически" : "Разобрано", "text-success"],
    dismissed: ["Отклонено", "text-muted-foreground"],
  };
  const [label, cls] = map[status] ?? [status, ""];
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium", cls)}>
      {status === "analyzing" ? <Loader2 className="size-3 animate-spin" /> : status === "suggested" ? <Sparkles className="size-3" /> : null}
      {label}
    </span>
  );
}

export function InboxShell({ items, view, aiReady, canWrite, selectedId, children }: {
  items: Item[]; view: string; aiReady: boolean; canWrite: boolean; selectedId: string | null; children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const qs = params.toString();
  const [pending, start] = useTransition();
  const [files, setFiles] = useState<{ id: string; name: string }[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dictating, setDictating] = useState(false);
  const text = useRef<HTMLTextAreaElement>(null);
  const compose = params.get("compose") === "1";
  useEffect(() => { if (compose) text.current?.focus(); }, [compose]);
  const confident = items.filter((i) => i.status === "suggested" && i.ai?.client?.match === "existing" && (i.ai.client.confidence ?? 0) >= 0.8);

  const cannotSubmit = pending || uploading || dictating;
  const submit = () => {
    if (cannotSubmit) return;
    start(async () => {
      const r = await addManualItem(text.current?.value ?? "", files.map((f) => f.id));
      if (!r.ok) return void toast.error(r.error);
      if (text.current) text.current.value = "";
      setFiles([]);
      toast.success(r.message ?? "");
      router.push(`/inbox/${r.id}`);
    });
  };

  return (
    <div className="-mx-4 -mt-5 flex flex-1 sm:-mx-6 lg:-mx-8 lg:-mb-10 lg:h-[calc(100dvh-3.5rem)]">
      <section aria-label="Входящие" className={cn("flex w-full shrink-0 flex-col border-r lg:w-[26rem]", selectedId && "hidden lg:flex")}>
        <div className="grid gap-3 border-b p-3">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">Входящие</h1>
            {canWrite && view === "new" && confident.length > 1 ? (
              <Button size="sm" variant="outline" className="ml-auto" disabled={pending || dictating}
                onClick={() => start(async () => { const r = await acceptConfident(confident.map((i) => i.id)); toast.success(r.message ?? ""); router.refresh(); })}>
                <CheckCheck />Принять уверенные ({confident.length})
              </Button>
            ) : null}
          </div>

          <Link className="flex min-h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium text-primary hover:bg-muted" href="/inbox/groups"><Bot size={16}/>Группы Telegram</Link>
          {canWrite ? <div className="rounded-xl border bg-card p-2 focus-within:ring-2 focus-within:ring-ring/40">
            <Textarea ref={text} rows={2} placeholder={aiReady ? "Вставьте текст, заметку о звонке или перешлите сюда что угодно — AI разберёт" : "Текст, заметка о звонке, файл — разберёте потом: клиент, задача, событие"} aria-label="Добавить во входящие"
              className="min-h-12 resize-none border-0 bg-transparent p-1 shadow-none focus-visible:ring-0 dark:bg-transparent"
              onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } }} />
            {files.length ? (
              <div className="flex flex-wrap gap-1 px-1 pb-1">
                {files.map((f) => (
                  <span key={f.id} className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-0.5 pl-2 text-xs">{f.name}
                    <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Убрать ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))}><X /></Button>
                  </span>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-1">
              <label className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-muted">
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Paperclip className="size-3.5" />}Файлы
                <input type="file" multiple hidden data-testid="inbox-files" onChange={async (e) => {
                  const list = Array.from(e.target.files ?? []);
                  e.target.value = "";
                  setUploading(true);
                  for (const f of list) {
                    const r = await fetch(`/api/documents/upload?filename=${encodeURIComponent(f.name)}`, { method: "POST", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
                    const j = await r.json().catch(() => ({}));
                    if (r.ok) setFiles((x) => [...x, { id: j.id, name: f.name }]); else toast.error(j.error ?? "Файл не загрузился");
                  }
                  setUploading(false);
                }} />
              </label>
              <VoiceButton label="Голосом" endpoint="/api/inbox/voice" disabled={pending} fileTestId="inbox-voice-file"
                onBusyChange={setDictating} onText={(value) => appendTo(text.current, value)} />
              <Button size="lg" className="ml-auto" onClick={submit} disabled={cannotSubmit}>Разобрать</Button>
            </div>
          </div> : null}
          <nav aria-label="Фильтр" className="flex gap-1">
            {VIEWS.map(([v, l]) => (
              <button key={v} type="button" aria-current={view === v ? "page" : undefined}
                onClick={() => start(() => router.replace(v === "new" ? pathname : `${pathname}?view=${v}`))}
                className={cn("rounded-md px-2 py-1 text-xs", view === v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</button>
            ))}
          </nav>
        </div>
        <ul className={cn("flex-1 overflow-y-auto", pending && "opacity-60")}>
          {items.length === 0 ? (
            <li className="flex flex-col items-center gap-2 p-10 text-center text-sm text-muted-foreground">
              <CheckCheck className="size-8 text-success" />{view === "new" ? "Всё разобрано" : "Пусто"}
            </li>
          ) : items.map((i) => {
            const Icon = SOURCE_ICON[i.source];
            return (
              <li key={i.id}>
                <Link href={`/inbox/${i.id}${qs ? `?${qs}` : ""}`} aria-current={selectedId === i.id ? "page" : undefined} data-testid={`inbox-${i.title}`}
                  className={cn("grid gap-1 border-b px-3 py-2.5 hover:bg-muted/50", selectedId === i.id && "bg-accent/60")}>
                  <div className="flex items-center gap-2">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-label={i.source} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{i.title}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatDue(i.createdAt, true).label}</span>
                  </div>
                  <div className="line-clamp-2 text-xs text-muted-foreground">{i.ai?.summary ?? i.snippet}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusChip status={i.status} autoApplied={i.autoApplied} />
                    {i.ai?.category ? <span className="rounded bg-muted px-1.5 text-[11px] text-muted-foreground">{CATEGORY_LABELS[i.ai.category as keyof typeof CATEGORY_LABELS]}</span> : null}
                    {i.ai?.urgency === "high" ? <span className="rounded bg-destructive/10 px-1.5 text-[11px] text-destructive">срочно</span> : null}
                    {i.clientName ? <span className="max-w-40 truncate rounded bg-accent px-1.5 text-[11px] text-accent-foreground">{i.clientName}</span> : null}
                    {i.docs ? <Paperclip className="size-3 text-muted-foreground" /> : null}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </section>
      <section aria-label="Разбор" className={cn("min-w-0 flex-1 overflow-y-auto", !selectedId && "hidden lg:block")}>{children}</section>
    </div>
  );
}
