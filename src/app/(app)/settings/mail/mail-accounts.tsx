"use client";

import { useActionState, useState, useTransition } from "react";

import { ChevronDown, Loader2, Mail, MoreHorizontal, Pause, Play, Plus, RefreshCw, Trash2, Pencil, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, StatusLine, type Status } from "@/components/app/status-badge";
import { guessPreset, MAIL_PRESETS, presetById, type MailPreset } from "@/lib/integrations/mail-presets";
import { cn } from "@/lib/utils";
import {
  deleteMailAccount, recheckMailAccount, saveMailAccount, setMailAccountActive, testMailAccount, type MailActionResult,
} from "./actions";

export type MailAccountRow = {
  id: string; email: string; displayName: string | null; provider: string; username: string;
  imapHost: string; imapPort: number; imapSecure: boolean; smtpHost: string; smtpPort: number; smtpSecure: boolean;
  ownerUserId: string | null; ownerName: string | null; isActive: boolean; status: Status;
  syncDays: number; saveAttachments: boolean; signature: string | null; syncedAt: string | null; syncError: string | null;
};

export function MailAccounts({ accounts, users }: { accounts: MailAccountRow[]; users: { id: string; name: string }[] }) {
  const [editing, setEditing] = useState<MailAccountRow | "new" | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<MailActionResult>) =>
    start(async () => {
      const r = await fn();
      if (r.error) toast.error(r.error);
      else if (r.check) (r.ok ? toast.success : toast.error)(r.ok ? "Ящик работает" : "Проверка не прошла");
      else if (r.message) toast.success(r.message);
    });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Рабочие ящики, из которых Рюрик будет получать и отправлять письма. Синхронизация писем — этап 3.</p>
        {accounts.length ? <Button onClick={() => setEditing("new")}><Plus />Подключить ящик</Button> : null}
      </div>

      {accounts.length === 0 ? (
        <Empty className="border bg-card/50 py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-12 rounded-2xl bg-accent text-accent-foreground [&_svg]:size-6"><Mail /></EmptyMedia>
            <EmptyTitle className="text-base">Ящики не подключены</EmptyTitle>
            <EmptyDescription>Подключите Яндекс, Mail.ru, Gmail или любой ящик с IMAP/SMTP. Понадобится пароль приложения.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent><Button onClick={() => setEditing("new")}><Plus />Подключить ящик</Button></EmptyContent>
        </Empty>
      ) : (
        <div className="grid gap-3">
          {accounts.map((a) => (
            <Card key={a.id} data-testid={`mail-${a.email}`} className={cn(!a.isActive && "opacity-60")}>
              <CardContent className="grid gap-3">
                <div className="flex items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Mail className="size-5" /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium">{a.email}</span>
                      <StatusBadge status={a.status} configured />
                      {!a.isActive ? <span className="text-xs text-muted-foreground">приостановлен</span> : null}
                    </div>
                    <p className="mt-0.5 truncate text-sm text-muted-foreground">
                      {presetById(a.provider).label} · {a.ownerName ? `личный: ${a.ownerName}` : "общий ящик команды"}
                      {a.displayName ? ` · подпись «${a.displayName}»` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {a.syncError ? <span className="text-destructive">Синхронизация: {a.syncError}</span>
                        : a.syncedAt ? `Письма проверены ${new Date(a.syncedAt).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "Письма ещё не загружались"}
                    </p>
                  </div>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Действия: ${a.email}`} disabled={pending}><MoreHorizontal /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      <DropdownMenuItem onSelect={() => setEditing(a)}><Pencil />Изменить</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => run(() => recheckMailAccount(a.id))}><RefreshCw />Проверить снова</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => run(() => setMailAccountActive(a.id, !a.isActive))}>
                        {a.isActive ? <><Pause />Приостановить</> : <><Play />Включить</>}
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => confirm(`Удалить ${a.email} из Рюрика? Письма в самом ящике не пострадают.`) && run(() => deleteMailAccount(a.id))}>
                        <Trash2 />Удалить
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {a.status && !a.status.ok ? <StatusLine status={a.status} /> : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {editing ? (
        <MailDialog key={editing === "new" ? "new" : editing.id} account={editing === "new" ? null : editing} users={users} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  );
}

function MailDialog({ account, users, onClose }: { account: MailAccountRow | null; users: { id: string; name: string }[]; onClose: () => void }) {
  const [provider, setProvider] = useState<MailPreset["id"]>((account?.provider as MailPreset["id"]) ?? "yandex");
  const [servers, setServers] = useState(() => {
    const p = presetById(account?.provider ?? "yandex");
    return {
      imapHost: account?.imapHost ?? p.imapHost, imapPort: String(account?.imapPort ?? p.imapPort), imapSecure: account?.imapSecure ?? p.imapSecure,
      smtpHost: account?.smtpHost ?? p.smtpHost, smtpPort: String(account?.smtpPort ?? p.smtpPort), smtpSecure: account?.smtpSecure ?? p.smtpSecure,
    };
  });
  const [owner, setOwner] = useState(account?.ownerUserId ?? "shared");
  const [showServers, setShowServers] = useState(provider === "custom");
  const preset = presetById(provider);

  const applyPreset = (id: MailPreset["id"]) => {
    setProvider(id);
    const p = presetById(id);
    if (id === "custom") return setShowServers(true);
    setServers({ imapHost: p.imapHost, imapPort: String(p.imapPort), imapSecure: p.imapSecure, smtpHost: p.smtpHost, smtpPort: String(p.smtpPort), smtpSecure: p.smtpSecure });
  };

  const prepare = (form: FormData) => {
    form.set("provider", provider);
    form.set("ownerUserId", owner);
    form.set("imapSecure", String(servers.imapSecure));
    form.set("smtpSecure", String(servers.smtpSecure));
    if (!form.get("saveAttachments")) form.set("saveAttachments", "false");
    return form;
  };
  const [testState, testDispatch, testing] = useActionState(testMailAccount, null as MailActionResult | null);
  const [saveState, saveDispatch, saving] = useActionState(async (prev: unknown, form: FormData) => {
    const r = await saveMailAccount(prev, form);
    if (r.check) {
      (r.ok ? toast.success : toast.warning)(r.message ?? "");
      if (r.ok) onClose();
    }
    return r;
  }, null as MailActionResult | null);
  const [, startTransition] = useTransition();
  const [lastAction, setLastAction] = useState<"test" | "save" | null>(null);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const which = ((e.nativeEvent as SubmitEvent).submitter as HTMLElement | null)?.dataset.action === "test" ? "test" : "save";
    const form = prepare(new FormData(e.currentTarget));
    setLastAction(which);
    startTransition(() => (which === "test" ? testDispatch(form) : saveDispatch(form)));
  };
  const last = lastAction === "test" ? testState : saveState;
  const err = last?.fieldErrors ?? {};
  const check = last?.check;
  const busy = testing || saving;

  const set = (k: keyof typeof servers) => (e: React.ChangeEvent<HTMLInputElement>) => setServers((s) => ({ ...s, [k]: e.target.value }));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{account ? `Ящик ${account.email}` : "Подключить почтовый ящик"}</DialogTitle>
          <DialogDescription>Пароль хранится зашифрованным и не показывается после сохранения.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} id="mail-form">
          {account ? <input type="hidden" name="id" value={account.id} /> : null}
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="mail-provider">Почтовый сервис</FieldLabel>
              <Select value={provider} onValueChange={(v) => applyPreset(v as MailPreset["id"])}>
                <SelectTrigger id="mail-provider" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{MAIL_PRESETS.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
              </Select>
              <FieldDescription>
                {preset.help}{" "}
                {preset.helpUrl ? <a className="inline-flex items-center gap-0.5 font-medium text-primary underline-offset-4 hover:underline" href={preset.helpUrl} target="_blank" rel="noreferrer">Создать пароль<ExternalLink className="size-3" /></a> : null}
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="mail-email">Email</FieldLabel>
              <Input
                id="mail-email" name="email" type="email" required defaultValue={account?.email} autoComplete="off" aria-invalid={!!err.email}
                onBlur={(e) => { if (!account) { const g = guessPreset(e.target.value); if (g !== "custom" && g !== provider) applyPreset(g); } }}
              />
              {err.email ? <FieldError>{err.email}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="mail-password">Пароль приложения</FieldLabel>
              <Input id="mail-password" name="password" type="password" autoComplete="new-password" aria-invalid={!!err.password}
                placeholder={account ? "Сохранён — оставьте пустым, чтобы не менять" : ""} />
              {err.password ? <FieldError>{err.password}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="mail-name">Имя отправителя (необязательно)</FieldLabel>
              <Input id="mail-name" name="displayName" defaultValue={account?.displayName ?? ""} placeholder="Например: ООО «Вкус мира»" />
            </Field>
            <Field>
              <FieldLabel htmlFor="mail-owner">Чей ящик</FieldLabel>
              <Select value={owner} onValueChange={setOwner}>
                <SelectTrigger id="mail-owner" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="shared">Общий ящик команды</SelectItem>
                  {users.map((u) => <SelectItem key={u.id} value={u.id}>Личный: {u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="mail-syncdays">Загрузить письма за, дней</FieldLabel>
                <Input id="mail-syncdays" name="syncDays" type="number" min={1} max={3650} defaultValue={account?.syncDays ?? 30} aria-invalid={!!err.syncDays} />
                {err.syncDays ? <FieldError>{err.syncDays}</FieldError> : null}
              </Field>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" name="saveAttachments" value="true" defaultChecked={account?.saveAttachments ?? true} className="size-4 accent-[var(--primary)]" />
                Сохранять вложения в «Документы»
              </label>
            </div>
            <Field>
              <FieldLabel htmlFor="mail-signature">Подпись в письмах</FieldLabel>
              <Textarea id="mail-signature" name="signature" rows={3} defaultValue={account?.signature ?? ""} placeholder={"С уважением,\nИван Петров\n+7 900 000-00-00"} />
            </Field>

            <button type="button" onClick={() => setShowServers((s) => !s)} className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground" aria-expanded={showServers}>
              <ChevronDown className={cn("size-4 transition-transform", showServers && "rotate-180")} />
              Серверы и логин
            </button>
            {showServers ? (
              <div className="grid gap-4 rounded-xl border p-4">
                <Field>
                  <FieldLabel htmlFor="mail-username">Логин (если отличается от email)</FieldLabel>
                  <Input id="mail-username" name="username" defaultValue={account && account.username !== account.email ? account.username : ""} autoComplete="off" />
                </Field>
                <ServerRow label="IMAP (входящие)" prefix="imap" host={servers.imapHost} port={servers.imapPort} secure={servers.imapSecure}
                  onHost={set("imapHost")} onPort={set("imapPort")} onSecure={(v) => setServers((s) => ({ ...s, imapSecure: v }))} err={err} />
                <ServerRow label="SMTP (отправка)" prefix="smtp" host={servers.smtpHost} port={servers.smtpPort} secure={servers.smtpSecure}
                  onHost={set("smtpHost")} onPort={set("smtpPort")} onSecure={(v) => setServers((s) => ({ ...s, smtpSecure: v }))} err={err} />
              </div>
            ) : (
              <>
                {(["imapHost", "imapPort", "smtpHost", "smtpPort"] as const).map((k) => <input key={k} type="hidden" name={k} value={servers[k]} />)}
              </>
            )}
            {check ? (
              <div className="grid gap-2">
                <StatusLine status={{ ok: check.imap.ok, message: check.imap.message, at: new Date().toISOString() }} />
                <StatusLine status={{ ok: check.smtp.ok, message: check.smtp.message, at: new Date().toISOString() }} />
              </div>
            ) : last?.error ? <FieldError>{last.error}</FieldError> : null}
          </FieldGroup>
        </form>
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose}>Отмена</Button>
          <Button type="submit" form="mail-form" variant="secondary" data-action="test" disabled={busy}>
            {testing ? <Loader2 className="animate-spin" /> : null}Проверить
          </Button>
          <Button type="submit" form="mail-form" data-action="save" disabled={busy}>{saving ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ServerRow({ label, prefix, host, port, secure, onHost, onPort, onSecure, err }: {
  label: string; prefix: "imap" | "smtp"; host: string; port: string; secure: boolean;
  onHost: (e: React.ChangeEvent<HTMLInputElement>) => void; onPort: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onSecure: (v: boolean) => void; err: Record<string, string>;
}) {
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{label}</legend>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Input aria-label={`${label}: сервер`} name={`${prefix}Host`} value={host} onChange={onHost} placeholder="imap.example.ru" aria-invalid={!!err[`${prefix}Host`]} />
        <Input aria-label={`${label}: порт`} name={`${prefix}Port`} value={port} onChange={onPort} inputMode="numeric" aria-invalid={!!err[`${prefix}Port`]} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={secure} onCheckedChange={(v) => onSecure(v === true)} />
        SSL/TLS
      </label>
      {err[`${prefix}Host`] || err[`${prefix}Port`] ? <FieldError>{err[`${prefix}Host`] ?? err[`${prefix}Port`]}</FieldError> : null}
    </fieldset>
  );
}
