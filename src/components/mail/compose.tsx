"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Clock, Loader2, Paperclip, Send, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { sendMessage } from "@/server/mail/actions";
import { listTemplates } from "@/server/templates";
import { draftReply } from "@/server/mail/extras";
import { InsertArticle } from "@/components/knowledge/insert-article";
import { useAi } from "@/components/app/ai-context";
import { Sparkles } from "lucide-react";
import { FileText } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type ComposeInit = { to?: string; cc?: string; subject?: string; text?: string; replyTo?: string; clientId?: string | null; billingDocId?: string | null; accountId?: string; clientName?: string; contactName?: string; documents?: { id: string; name: string }[] };

export function ComposeForm({ accounts, init, onSent, compact }: {
  accounts: { id: string; email: string }[]; init: ComposeInit; onSent?: (threadId?: string) => void; compact?: boolean;
}) {
  const router = useRouter();
  const [account, setAccount] = useState(init.accountId ?? accounts[0]?.id ?? "");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [docs, setDocs] = useState<{ id: string; name: string }[]>(init.documents ?? []);
  const [pending, start] = useTransition();
  const fileInput = `compose-files-${init.replyTo ?? "new"}`;
  const [busy, setBusy] = useState(false);
  const [templates, setTemplates] = useState<{ id: string; name: string; subject: string; body: string }[] | null>(null);
  const formId = `compose-${init.replyTo ?? "new"}`;
  const [more, setMore] = useState(false);
  const [sendAt, setSendAt] = useState("");
  const applyTemplate = (t: { subject: string; body: string }) => {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    if (!form) return;
    const fill = (s: string) => s.replaceAll("{клиент}", init.clientName ?? "").replaceAll("{контакт}", init.contactName ?? "").replaceAll("{менеджер}", "");
    const subj = form.elements.namedItem("subject") as HTMLInputElement;
    const text = form.elements.namedItem("text") as HTMLTextAreaElement;
    if (t.subject && !subj.value) subj.value = fill(t.subject);
    text.value = fill(t.body) + (text.value ? `\n${text.value}` : "");
  };

  const ai = useAi();
  const [drafting, setDrafting] = useState(false);
  const draft = async (messageId: string) => {
    const form = document.getElementById(formId) as HTMLFormElement | null;
    const area = form?.elements.namedItem("text") as HTMLTextAreaElement | null;
    if (!area) return;
    const before = area.value;
    const quote = init.text ?? "";
    const untouched = before.endsWith(quote);
    const instruction = untouched ? before.slice(0, before.length - quote.length).trim() : "";
    setDrafting(true);
    const r = await draftReply(messageId, instruction).catch(() => ({ ok: false, error: "Не получилось составить черновик", text: undefined }));
    setDrafting(false);
    if (!r.ok || !r.text) { toast.error(r.error ?? "Пустой ответ"); return; }
    area.value = untouched ? `${r.text}${quote}` : `${r.text}\n\n${before}`;
    toast.success("Черновик готов — проверьте перед отправкой", { action: { label: "Вернуть мой текст", onClick: () => { area.value = before; } } });
  };

  if (!accounts.length) return <p className="text-sm text-muted-foreground">Нет подключённых ящиков — добавьте в Настройки → Почта.</p>;
  return (
    <form
      id={formId}
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("accountId", account);
        fd.set("documentIds", docs.map((d) => d.id).join(","));
        if (init.replyTo) fd.set("replyTo", init.replyTo);
        if (init.clientId) fd.set("clientId", init.clientId);
        if (init.billingDocId) fd.set("billingDocId", init.billingDocId);
        start(async () => {
          const r = await sendMessage(fd);
          setErrors(r.fieldErrors ?? {});
          if (!r.ok) { if (r.error) toast.error(r.error); return; }
          toast.success(r.message ?? "Отправлено");
          onSent?.(r.threadId);
          router.refresh();
        });
      }}
    >
      {accounts.length > 1 || !compact ? (
        <Field>
          <FieldLabel htmlFor="c-from">От кого</FieldLabel>
          <Select value={account} onValueChange={setAccount}>
            <SelectTrigger id="c-from" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{accounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.email}</SelectItem>)}</SelectContent>
          </Select>
        </Field>
      ) : null}
      <Field>
        <FieldLabel htmlFor="c-to">Кому</FieldLabel>
        <Input id="c-to" name="to" defaultValue={init.to} placeholder="адрес@пример.ру, ещё@пример.ру" aria-invalid={!!errors.to} />
        {errors.to ? <FieldError>{errors.to}</FieldError> : null}
      </Field>
      {!compact ? (
        <Field>
          <FieldLabel htmlFor="c-cc">Копия</FieldLabel>
          <Input id="c-cc" name="cc" defaultValue={init.cc} aria-invalid={!!errors.cc} />
          {errors.cc ? <FieldError>{errors.cc}</FieldError> : null}
        </Field>
      ) : <input type="hidden" name="cc" value={init.cc ?? ""} />}
      <Field>
        <FieldLabel htmlFor="c-subject">Тема</FieldLabel>
        <Input id="c-subject" name="subject" defaultValue={init.subject} />
      </Field>
      <Field>
        <FieldLabel htmlFor="c-text">Текст</FieldLabel>
        <Textarea id="c-text" name="text" rows={compact ? 5 : 9} defaultValue={init.text} aria-invalid={!!errors.text} />
        {errors.text ? <FieldError>{errors.text}</FieldError> : null}
      </Field>
      {init.replyTo && ai ? (
        <div>
          <Button type="button" variant="outline" size="sm" disabled={drafting || pending} onClick={() => void draft(init.replyTo!)}>
            {drafting ? <Loader2 className="animate-spin" /> : <Sparkles />}Черновик от Claude
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">Можно сначала написать пару слов, что ответить, — Claude развернёт их в письмо</p>
        </div>
      ) : null}
      {/* Always mounted (only hidden), so a chosen time is sent even when the panel is collapsed. */}
      {(
        <div className="grid gap-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2" hidden={!more}>
          <Field>
            <FieldLabel htmlFor={`${formId}-at`}>Отправить позже (по Москве)</FieldLabel>
            <Input id={`${formId}-at`} name="sendAt" type="datetime-local" value={sendAt} onChange={(e) => setSendAt(e.target.value)} aria-invalid={!!errors.sendAt} />
            {errors.sendAt ? <FieldError>{errors.sendAt}</FieldError> : null}
          </Field>
          <Field>
            <FieldLabel htmlFor={`${formId}-fu`}>Напомнить, если не ответят</FieldLabel>
            <select id={`${formId}-fu`} name="followupDays" defaultValue="0" className="h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30">
              <option value="0">Не напоминать</option>
              {[1, 2, 3, 5, 7, 14].map((d) => <option key={d} value={d}>Через {d} {d === 1 ? "день" : d < 5 ? "дня" : "дней"}</option>)}
            </select>
          </Field>
        </div>
      )}
      {docs.length ? (
        <div className="flex flex-wrap gap-1.5">
          {docs.map((d) => (
            <span key={d.id} className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-xs">
              {d.name}
              <Button type="button" variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Убрать ${d.name}`} onClick={() => setDocs((x) => x.filter((y) => y.id !== d.id))}><X /></Button>
            </span>
          ))}
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" disabled={pending || busy}>{pending ? <Loader2 className="animate-spin" /> : sendAt ? <Clock /> : <Send />}{sendAt ? "Запланировать" : "Отправить"}</Button>
        <Button type="button" variant="ghost" size="sm" aria-expanded={more} onClick={() => setMore(!more)}><Clock />{sendAt && !more ? `Позже: ${sendAt.replace("T", " ")}` : "Позже / напомнить"}</Button>
        <DropdownMenu onOpenChange={(o) => { if (o && !templates) void listTemplates().then(setTemplates); }}>
          <DropdownMenuTrigger asChild><Button type="button" variant="ghost" size="sm"><FileText />Шаблон</Button></DropdownMenuTrigger>
          <DropdownMenuContent>
            {templates === null ? <DropdownMenuItem disabled>Загрузка…</DropdownMenuItem> : templates.length ? templates.map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => applyTemplate(t)}>{t.name}</DropdownMenuItem>
            )) : <DropdownMenuItem disabled>Шаблонов нет</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
        <InsertArticle onPick={(text) => {
          const area = (document.getElementById(formId) as HTMLFormElement | null)?.elements.namedItem("text") as HTMLTextAreaElement | null;
          if (!area) return;
          const at = area.selectionStart ?? 0;
          area.value = `${area.value.slice(0, at)}${text}${area.value.slice(area.selectionEnd ?? at)}`;
          area.focus();
        }} />
        <label htmlFor={fileInput} className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Paperclip className="size-4" />}Вложить
        </label>
        <input id={fileInput} type="file" multiple hidden onChange={async (e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          setBusy(true);
          for (const f of files) {
            const p = new URLSearchParams({ filename: f.name });
            if (init.clientId) p.set("clientId", init.clientId);
            const r = await fetch(`/api/documents/upload?${p}`, { method: "POST", body: f, headers: { "Content-Type": f.type || "application/octet-stream" } });
            const j = await r.json().catch(() => ({}));
            if (r.ok) setDocs((x) => [...x, { id: j.id, name: f.name }]); else toast.error(`${f.name}: ${j.error ?? "не загрузился"}`);
          }
          setBusy(false);
        }} />
      </div>
    </form>
  );
}

export function ComposeDialog({ open, onOpenChange, accounts, init }: { open: boolean; onOpenChange: (o: boolean) => void; accounts: { id: string; email: string }[]; init: ComposeInit }) {
  const router = useRouter();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Новое письмо</DialogTitle>
          <DialogDescription className="sr-only">Написать письмо</DialogDescription>
        </DialogHeader>
        <ComposeForm accounts={accounts} init={init} onSent={(threadId) => { onOpenChange(false); if (threadId) router.push(`/mail/${threadId}`); }} />
      </DialogContent>
    </Dialog>
  );
}
