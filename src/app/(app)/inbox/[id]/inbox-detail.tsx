"use client";

import { useAi } from "@/components/app/ai-context";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { ArrowLeft, Ban, Check, Link2, Loader2, Mail, Plus, RotateCcw, Sparkles, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { ClientPicker } from "@/components/crm/client-picker";
import { DocThumb } from "@/components/documents/doc-icon";
import { ComposeForm } from "@/components/mail/compose";
import { ACTION_LABELS, CATEGORY_LABELS, type AiSuggestion } from "@/lib/ai/schema";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { acceptItem, dismissItem, reanalyzeItem } from "@/server/inbox/actions";
import { SOURCE_ICON, StatusChip } from "../inbox-shell";
import type { ClientContext } from "@/server/mail/context";
import { formatMoney } from "@/lib/crm/constants";

type Item = {
  id: string; groupUrl?: string|null; source: "email" | "telegram" | "manual" | "document"; title: string; body: string; fromLabel: string | null; status: string; aiError: string | null;
  clientId: string | null; clientName: string | null; userName: string | null; createdAt: string; aiModel: string | null; ai: AiSuggestion | null;
  docs: { id: string; title: string; mime: string; hasThumb: number; size: number }[]; autoApplied: boolean;
};
type Action = AiSuggestion["actions"][number];

const empty = (item: Item): AiSuggestion => ({
  summary: item.title, category: "other", urgency: "normal",
  client: { match: item.clientId ? "existing" : "none", clientId: item.clientId, confidence: 1, name: null, inn: null, email: null, phone: null },
  contactPerson: null, actions: [], replyDraft: null,
});

export function InboxDetail({ item, mail, clients, accounts, aiReady, context }: {
  item: Item; mail: { threadId: string; from: string | null; subject: string; messageId: string; accountId: string } | null;
  clients: { id: string; name: string }[]; accounts: { id: string; email: string }[]; aiReady: boolean; context: ClientContext | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const ai = useAi();
  const [s, setS] = useState<AiSuggestion>(() => item.ai ?? empty(item));
  const [selected, setSelected] = useState<Set<number>>(() => new Set((item.ai?.actions ?? []).map((_, i) => i)));
  const [mode, setMode] = useState<"existing" | "new" | "none">(s.client.match);
  const [clientId, setClientId] = useState<string>(s.client.clientId ?? item.clientId ?? "");
  const [newClient, setNewClient] = useState({ name: s.client.name ?? "", inn: s.client.inn ?? "", email: s.client.email ?? "", phone: s.client.phone ?? "" });
  const [replying, setReplying] = useState(false);
  const Icon = SOURCE_ICON[item.source];
  const closed = item.status === "done" || item.status === "dismissed";

  useEffect(() => {
    if (item.status !== "analyzing") return;
    const t = setInterval(() => router.refresh(), 3000);
    return () => clearInterval(t);
  }, [item.status, router]);

  const setAction = (i: number, patch: Partial<Action>) => setS((x) => ({ ...x, actions: x.actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) }));
  const addAction = () => {
    setS((x) => ({ ...x, actions: [...x.actions, { type: "task", title: "", details: null, date: null, time: null, amount: null }] }));
    setSelected((sel) => new Set([...sel, s.actions.length]));
  };
  const removeAction = (i: number) => {
    setS((x) => ({ ...x, actions: x.actions.filter((_, j) => j !== i) }));
    setSelected((sel) => new Set([...sel].filter((j) => j !== i).map((j) => (j > i ? j - 1 : j))));
  };

  const accept = (linkOnly = false) => {
    const clientChoice =
      mode === "existing" ? (clientId ? { mode, id: clientId } : null)
        : mode === "new" ? (newClient.name.trim() ? { mode, ...newClient } : null)
          : { mode: "none" as const };
    if (!clientChoice) return void toast.error(mode === "existing" ? "Выберите клиента" : "Укажите название нового клиента");
    const actions = s.actions.map((a) => ({ ...a, title: a.title.trim() }));
    const idx = linkOnly ? [] : [...selected].filter((i) => actions[i]?.title);
    start(async () => {
      const r = await acceptItem(item.id, { suggestion: { ...s, actions }, actionIndexes: idx, clientChoice });
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "Готово");
      router.push("/inbox");
    });
  };

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 sm:p-6">
      <Link href="/inbox" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:hidden"><ArrowLeft className="size-4" />Входящие</Link>
      <header className="grid gap-1">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Icon className="size-4" />
          {{ email: "Письмо", telegram: `Telegram${item.userName ? ` · ${item.userName}` : ""}`, manual: `Добавлено вручную${item.userName ? ` · ${item.userName}` : ""}`, document: "Документ" }[item.source]}
          <span>· {formatDateTime(item.createdAt)}</span>
          <span className="ml-auto"><StatusChip status={item.status} autoApplied={item.autoApplied} /></span>
        </div>
        <h2 className="text-xl font-semibold tracking-tight">{item.title}</h2>
        {item.groupUrl?<a className="text-sm text-primary underline" href={item.groupUrl} target="_blank" rel="noopener noreferrer">Открыть сообщение в Telegram</a>:null}
        {item.fromLabel ? <p className="text-sm text-muted-foreground">От: {item.fromLabel}</p> : null}
      </header>

      {item.body ? (
        <details className="group rounded-xl border bg-card" open={item.body.length < 1200}>
          <summary className="cursor-pointer list-none px-4 py-2.5 text-sm font-medium">Исходный текст <span className="text-muted-foreground group-open:hidden">— показать</span></summary>
          <div className="max-h-96 overflow-y-auto border-t px-4 py-3 text-sm whitespace-pre-wrap">{item.body}</div>
        </details>
      ) : null}
      {item.docs.length ? (
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {item.docs.map((d) => (
            <Link key={d.id} href={`/documents/${d.id}`} className="overflow-hidden rounded-lg border bg-card text-xs hover:shadow-sm">
              <DocThumb id={d.id} mime={d.mime} title={d.title} hasThumb={d.hasThumb} className="aspect-[4/3] border-b" />
              <div className="truncate p-1.5">{d.title}</div>
            </Link>
          ))}
        </div>
      ) : null}

      {item.status === "analyzing" ? (
        <div className="flex items-center gap-2 rounded-xl border border-primary/30 bg-accent/50 p-4 text-sm"><Loader2 className="size-4 animate-spin" />Claude разбирает… обычно 5–20 секунд.</div>
      ) : null}
      {item.aiError && ai ? <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm">{item.aiError}</div> : null}

      {!closed && item.status !== "analyzing" ? (
        <Card className="gap-4">
          <CardHeader>
            <CardTitle className="flex flex-wrap items-center gap-2 text-base">
              {item.ai ? <Sparkles className="size-4 text-primary" /> : null}{item.ai ? "Предложение AI" : "Разбор вручную"}
              {item.ai ? <span className="rounded bg-muted px-1.5 text-xs font-normal">{CATEGORY_LABELS[s.category]}</span> : null}
              {s.urgency === "high" ? <span className="rounded bg-destructive/10 px-1.5 text-xs font-normal text-destructive">срочно</span> : null}
            </CardTitle>
            {item.ai ? <p className="text-sm text-muted-foreground">{s.summary}</p> : null}
          </CardHeader>
          <CardContent className="grid gap-5">
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Клиент {item.ai && s.client.match === "existing" ? <span className="font-normal text-muted-foreground">· уверенность {Math.round(s.client.confidence * 100)}%</span> : null}</legend>
              <div className="inline-flex w-fit rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="Клиент">
                {([["existing", "Существующий"], ["new", "Новый"], ["none", "Без клиента"]] as const).map(([v, l]) => (
                  <button key={v} type="button" role="radio" aria-checked={mode === v} onClick={() => setMode(v)}
                    className={cn("rounded-lg px-3 py-1 text-sm", mode === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}>{l}</button>
                ))}
              </div>
              {mode === "existing" ? <ClientPicker options={clients} defaultValue={clientId} label="Клиент из базы" onChange={setClientId} /> : null}
              {mode === "new" ? (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Input aria-label="Название нового клиента" placeholder="Название" value={newClient.name} onChange={(e) => setNewClient({ ...newClient, name: e.target.value })} className="sm:col-span-2" />
                  <Input aria-label="ИНН" placeholder="ИНН" value={newClient.inn} onChange={(e) => setNewClient({ ...newClient, inn: e.target.value })} />
                  <Input aria-label="Телефон" placeholder="Телефон" value={newClient.phone} onChange={(e) => setNewClient({ ...newClient, phone: e.target.value })} />
                  <Input aria-label="Email" placeholder="Email" value={newClient.email} onChange={(e) => setNewClient({ ...newClient, email: e.target.value })} className="sm:col-span-2" />
                </div>
              ) : null}
              {context && mode === "existing" && clientId === context.id && (context.deals.length || context.tasks.length) ? (
                <div className="grid gap-1 rounded-lg bg-muted/50 p-2.5 text-xs">
                  <span className="font-medium">Уже есть у клиента «{context.name}»:</span>
                  {context.deals.map((d) => <Link key={d.id} href={`/deals/${d.id}`} className="truncate hover:underline">сделка «{d.title}» — {d.stage}, {formatMoney(d.amount)}</Link>)}
                  {context.tasks.map((t) => <span key={t.id} className="truncate">задача «{t.title}»</span>)}
                </div>
              ) : null}
              {s.contactPerson ? <p className="text-xs text-muted-foreground">Контактное лицо будет добавлено: {s.contactPerson.name}{s.contactPerson.position ? `, ${s.contactPerson.position}` : ""}</p> : null}
            </fieldset>

            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Действия</legend>
              {s.actions.length === 0 ? <p className="text-sm text-muted-foreground">Нет действий — можно добавить.</p> : null}
              {s.actions.map((a, i) => (
                <div key={i} className={cn("grid gap-2 rounded-xl border p-3", !selected.has(i) && "opacity-60")} data-testid={`action-${i}`}>
                  <div className="flex items-center gap-2">
                    <Checkbox checked={selected.has(i)} aria-label={`Выполнить действие ${i + 1}`} onCheckedChange={(v) => setSelected((sel) => { const n = new Set(sel); if (v) n.add(i); else n.delete(i); return n; })} />
                    <Select value={a.type} onValueChange={(v) => setAction(i, { type: v as Action["type"] })}>
                      <SelectTrigger size="sm" className="w-32" aria-label="Тип действия"><SelectValue /></SelectTrigger>
                      <SelectContent>{Object.entries(ACTION_LABELS).map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input value={a.title} onChange={(e) => setAction(i, { title: e.target.value })} aria-label={`Действие ${i + 1}`} className="h-8 flex-1" />
                    <Button variant="ghost" size="icon-sm" aria-label="Удалить действие" onClick={() => removeAction(i)}><Trash2 /></Button>
                  </div>
                  <div className="flex flex-wrap gap-2 pl-6">
                    {a.type !== "note" ? <Input type="date" value={a.date ?? ""} onChange={(e) => setAction(i, { date: e.target.value || null })} aria-label="Дата" className="h-8 w-40" /> : null}
                    {a.type === "task" || a.type === "event" ? <Input type="time" value={a.time ?? ""} onChange={(e) => setAction(i, { time: e.target.value || null })} aria-label="Время" className="h-8 w-28" /> : null}
                    {a.type === "deal" ? <Input inputMode="decimal" value={a.amount ?? ""} onChange={(e) => setAction(i, { amount: e.target.value ? Number(e.target.value.replace(/\s/g, "").replace(",", ".")) : null })} aria-label="Сумма" placeholder="Сумма, ₽" className="h-8 w-36" /> : null}
                    {a.type === "event" && !a.date ? <span className="self-center text-xs text-destructive">Для события нужна дата</span> : null}
                  </div>
                  {a.details !== null || a.type === "note" ? (
                    <Textarea rows={2} value={a.details ?? ""} onChange={(e) => setAction(i, { details: e.target.value || null })} aria-label="Подробности" className="ml-6 min-h-12 w-[calc(100%-1.5rem)] text-sm" />
                  ) : null}
                </div>
              ))}
              <Button variant="ghost" size="sm" className="w-fit" onClick={addAction}><Plus />Действие</Button>
            </fieldset>

            {mail && (s.replyDraft || accounts.length) ? (
              <div className="grid gap-2">
                <span className="text-sm font-medium">Ответ на письмо</span>
                {replying ? (
                  <ComposeForm compact accounts={accounts} onSent={() => setReplying(false)}
                    init={{ replyTo: mail.messageId, accountId: mail.accountId, to: mail.from ?? "", subject: /^re:/i.test(mail.subject) ? mail.subject : `Re: ${mail.subject}`, text: s.replyDraft ?? "", clientId: mode === "existing" ? clientId : null }} />
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    {s.replyDraft ? <p className="min-w-0 flex-1 rounded-lg bg-muted/50 p-2 text-sm whitespace-pre-wrap">{s.replyDraft}</p> : null}
                    <Button variant="outline" size="sm" onClick={() => setReplying(true)}><Mail />{s.replyDraft ? "Ответить этим текстом" : "Ответить"}</Button>
                  </div>
                )}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {closed ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-card p-4 text-sm">
          {item.status === "done" ? <><Check className="size-4 text-success" />Разобрано{item.clientName && item.clientId ? <> · <Link href={`/clients/${item.clientId}`} className="font-medium text-primary hover:underline">{item.clientName}</Link></> : null}</> : "Отклонено"}
          {item.status === "dismissed" ? <Button variant="outline" size="sm" className="ml-auto" onClick={() => start(async () => { await dismissItem(item.id, false); router.refresh(); })}><Undo2 />Вернуть</Button> : null}
        </div>
      ) : (
        <div className="sticky bottom-20 flex flex-wrap gap-2 rounded-2xl border bg-background/90 p-3 shadow-sm backdrop-blur lg:bottom-4">
          <Button onClick={() => accept()} disabled={pending || item.status === "analyzing"}>{pending ? <Loader2 className="animate-spin" /> : <Check />}Принять</Button>
          <Button variant="outline" onClick={() => accept(true)} disabled={pending || mode === "none"}><Link2 />Только привязать</Button>
          <Button variant="ghost" onClick={() => start(async () => { const r = await dismissItem(item.id); toast.success(r.message ?? ""); router.push("/inbox"); })} disabled={pending}><Ban />Отклонить</Button>
          {aiReady ? <Button variant="ghost" className="ml-auto" onClick={() => start(async () => { const r = await reanalyzeItem(item.id); if (r.ok) toast.success(r.message ?? ""); else toast.error(r.error); router.refresh(); })} disabled={pending}><RotateCcw />Разобрать заново</Button> : null}
        </div>
      )}
      {item.aiModel ? <p className="text-xs text-muted-foreground">Модель: {item.aiModel}</p> : null}
    </article>
  );
}
