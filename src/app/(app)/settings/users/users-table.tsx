"use client";

import { useActionState, useState, useTransition } from "react";
import { ArrowRightLeft, Copy, KeyRound, MoreHorizontal, Send, Unlink, UserPlus, X, UserRoundCheck, UserRoundX } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup,
  DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { UserAvatar } from "@/components/app/user-avatar";
import { createUser, resetUserPassword, setUserActive, setUserRole, transferUserWork, type ActionResult } from "../actions";
import { createTelegramInvite, revokeTelegramInvite, unlinkUserTelegram } from "@/server/telegram/actions";

export type UserRow = { id: string; name: string; email: string; role: Role; active: boolean; createdAt: string; telegram: string | null; invited: boolean };

const dateFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/Moscow" });

function report(res: ActionResult<unknown>) {
  if (res.ok) toast.success(res.message ?? "Готово");
  else toast.error(res.error ?? "Не удалось выполнить действие");
}

export function UsersTable({ users, meId }: { users: UserRow[]; meId: string }) {
  const [createOpen, setCreateOpen] = useState(false);
  // Secret stays in state while the dialog animates out; `secretOpen` drives visibility.
  const [secret, setSecretValue] = useState<{ title: string; email: string; password: string } | null>(null);
  const [secretOpen, setSecretOpen] = useState(false);
  const [transfer, setTransfer] = useState<UserRow | null>(null);
  const setSecret = (s: { title: string; email: string; password: string }) => {
    setSecretValue(s);
    setSecretOpen(true);
  };
  const [pending, startTransition] = useTransition();
  const [invite, setInvite] = useState<Invite | null>(null);

  const act = (fn: () => Promise<ActionResult<unknown>>) => startTransition(async () => report(await fn()));

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {users.length} {plural(users.length, "пользователь", "пользователя", "пользователей")}
        </p>
        <Button onClick={() => setCreateOpen(true)}>
          <UserPlus />
          Добавить
        </Button>
      </div>

      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Пользователь</TableHead>
              <TableHead className="hidden sm:table-cell">Роль</TableHead>
              <TableHead className="hidden md:table-cell">Добавлен</TableHead>
              <TableHead className="w-10"><span className="sr-only">Действия</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((u) => (
              <TableRow key={u.id} data-testid={`user-row-${u.email}`} className={u.active ? undefined : "bg-muted/40"}>
                <TableCell>
                  <div className="flex min-w-0 items-center gap-3">
                    <UserAvatar name={u.name} className="size-8" />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-medium">{u.name}</span>
                        {u.id === meId ? <Badge variant="secondary">Вы</Badge> : null}
                        {!u.active ? <Badge variant="outline">Отключён</Badge> : null}
                      </div>
                      <div className="truncate text-xs text-muted-foreground">{u.email}</div>
                      {u.telegram ? <div className="truncate text-xs text-muted-foreground">Telegram: {u.telegram}</div> : null}
                      {u.invited ? <div className="truncate text-xs text-muted-foreground">Приглашение в Telegram ждёт</div> : null}
                      <div className="text-xs text-muted-foreground sm:hidden">{ROLE_LABELS[u.role]}</div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <Badge variant={u.role === "admin" ? "default" : "secondary"}>{ROLE_LABELS[u.role]}</Badge>
                </TableCell>
                <TableCell className="hidden text-muted-foreground tabular md:table-cell">{dateFmt.format(new Date(u.createdAt))}</TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Действия: ${u.name}`} disabled={pending}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-56">
                      <DropdownMenuLabel>Роль</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={u.role} onValueChange={(r) => act(() => setUserRole(u.id, r))}>
                        <DropdownMenuRadioItem value="admin">{ROLE_LABELS.admin}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="manager">{ROLE_LABELS.manager}</DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="observer">{ROLE_LABELS.observer}</DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() =>
                          startTransition(async () => {
                            const res = await resetUserPassword(u.id);
                            if (res.ok && res.data) setSecret({ title: "Новый пароль", email: u.email, password: res.data.password });
                            else report(res);
                          })
                        }
                      >
                        <KeyRound />
                        Сбросить пароль
                      </DropdownMenuItem>
                      {u.active ? (
                        <DropdownMenuItem onSelect={() => startTransition(async () => {
                          const res = await createTelegramInvite(u.id);
                          if (res.ok && res.url && res.qr) setInvite({ name: u.name, url: res.url, qr: res.qr, linked: u.telegram });
                          else toast.error(res.error ?? "Не получилось");
                        })}>
                          <Send />
                          Пригласить в Telegram
                        </DropdownMenuItem>
                      ) : null}
                      {u.invited ? (
                        <DropdownMenuItem onSelect={() => startTransition(async () => { const res = await revokeTelegramInvite(u.id); (res.ok ? toast.success : toast.error)(res.message ?? res.error ?? ""); })}>
                          <X />
                          Отозвать приглашение
                        </DropdownMenuItem>
                      ) : null}
                      {u.telegram ? (
                        <DropdownMenuItem onSelect={() => {
                          if (confirm(`Отвязать Telegram у «${u.name}»?`)) startTransition(async () => { const res = await unlinkUserTelegram(u.id); (res.ok ? toast.success : toast.error)(res.message ?? res.error ?? ""); });
                        }}>
                          <Unlink />
                          Отвязать Telegram
                        </DropdownMenuItem>
                      ) : null}
                      <DropdownMenuItem onSelect={() => setTransfer(u)}>
                        <ArrowRightLeft />
                        Передать дела…
                      </DropdownMenuItem>
                      {u.active ? (
                        <DropdownMenuItem variant="destructive" disabled={u.id === meId} onSelect={() => act(() => setUserActive(u.id, false))}>
                          <UserRoundX />
                          Отключить
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => act(() => setUserActive(u.id, true))}>
                          <UserRoundCheck />
                          Включить
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      {transfer ? (
        <Dialog open onOpenChange={(o) => !o && setTransfer(null)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Передать дела: {transfer.name}</DialogTitle>
              <DialogDescription>Клиенты, открытые сделки, открытые задачи и переписки перейдут выбранному сотруднику.</DialogDescription>
            </DialogHeader>
            <form className="grid gap-3" onSubmit={(e) => {
              e.preventDefault();
              const to = String(new FormData(e.currentTarget).get("to") ?? "");
              act(() => transferUserWork(transfer.id, to));
              setTransfer(null);
            }}>
              <Field>
                <FieldLabel htmlFor="transfer-to">Кому</FieldLabel>
                <select id="transfer-to" name="to" required defaultValue="" className="h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30">
                  <option value="" disabled>Выберите сотрудника</option>
                  {users.filter((x) => x.id !== transfer.id && x.active && x.role !== "observer").map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Button type="submit" className="w-fit" disabled={pending}>Передать</Button>
            </form>
          </DialogContent>
        </Dialog>
      ) : null}

      <CreateUserDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={(email, password) => setSecret({ title: "Пользователь создан", email, password })}
      />
      <SecretDialog secret={secret} open={secretOpen} onClose={() => setSecretOpen(false)} />
      {invite ? <InviteDialog invite={invite} onClose={() => setInvite(null)} /> : null}
    </div>
  );
}

function CreateUserDialog({
  open, onOpenChange, onCreated,
}: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (email: string, password: string) => void }) {
  const [role, setRole] = useState<Role>("manager");
  const [state, action, pending] = useActionState(
    async (prev: unknown, form: FormData) => {
      form.set("role", role);
      const res = await createUser(prev, form);
      if (res.ok && res.data) {
        onOpenChange(false);
        onCreated(String(form.get("email")).trim().toLowerCase(), res.data.password);
      }
      return res;
    },
    null,
  );
  const err = state && !state.ok ? state.fieldErrors : undefined;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Новый пользователь</DialogTitle>
          <DialogDescription>Пароль можно задать сразу или оставить пустым — сгенерируем надёжный.</DialogDescription>
        </DialogHeader>
        <form action={action} id="create-user-form">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="cu-name">Имя</FieldLabel>
              <Input id="cu-name" name="name" autoComplete="off" required aria-invalid={!!err?.name} />
              {err?.name ? <FieldError>{err.name}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="cu-email">Email</FieldLabel>
              <Input id="cu-email" name="email" type="email" autoComplete="off" required aria-invalid={!!err?.email} />
              {err?.email ? <FieldError>{err.email}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="cu-role">Роль</FieldLabel>
              <Select value={role} onValueChange={(v) => setRole(v as Role)}>
                <SelectTrigger id="cu-role" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="manager">{ROLE_LABELS.manager}</SelectItem>
                  <SelectItem value="observer">{ROLE_LABELS.observer}</SelectItem>
                  <SelectItem value="admin">{ROLE_LABELS.admin}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="cu-password">Пароль</FieldLabel>
              <Input id="cu-password" name="password" type="text" autoComplete="new-password" aria-invalid={!!err?.password} />
              <FieldDescription>Не короче 10 символов. Пусто — сгенерируем.</FieldDescription>
              {err?.password ? <FieldError>{err.password}</FieldError> : null}
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button type="submit" form="create-user-form" disabled={pending}>Создать</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecretDialog({
  secret, open, onClose,
}: { secret: { title: string; email: string; password: string } | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{secret?.title}</DialogTitle>
          <DialogDescription>Передайте пароль пользователю. Больше он показан не будет. Чтобы сотрудник входил через Telegram, пригласите его из меню «⋯».</DialogDescription>
        </DialogHeader>
        {secret ? <SecretValue key={secret.password} email={secret.email} password={secret.password} /> : null}
        <DialogFooter>
          <Button onClick={onClose}>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SecretValue({ email, password }: { email: string; password: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2 rounded-xl border bg-muted/40 p-4 text-sm">
      <div className="text-muted-foreground">{email}</div>
      <div className="flex items-center justify-between gap-2">
        <code data-testid="secret-password" className="font-mono text-base tracking-wide">{password}</code>
        <Button
          variant="outline"
          size="sm"
          onClick={async () => {
            await navigator.clipboard.writeText(password).catch(() => undefined);
            setCopied(true);
          }}
        >
          <Copy />
          {copied ? "Скопировано" : "Копировать"}
        </Button>
      </div>
    </div>
  );
}

type Invite = { name: string; url: string; qr: string; linked: string | null };

function InviteDialog({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Приглашение: {invite.name}</DialogTitle>
          <DialogDescription>
            Отправьте ссылку лично этому человеку: кто откроет её первым, тот и получит доступ под этим именем. Действует 72 часа, один раз.
            {invite.linked ? ` Сейчас привязан ${invite.linked} — приглашение заменит его.` : ""}
          </DialogDescription>
        </DialogHeader>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={invite.qr} alt="QR-код приглашения" width={180} height={180} className="justify-self-center rounded-lg bg-white p-1" />
        <Input readOnly value={invite.url} aria-label="Ссылка приглашения" data-testid="invite-link" onFocus={(e) => e.currentTarget.select()} />
        <DialogFooter>
          <Button variant="outline" onClick={() => {
            // Over plain http (the VPN address) the clipboard API is missing.
            if (!navigator.clipboard) return void toast.error("Выделите ссылку и скопируйте вручную");
            void navigator.clipboard.writeText(invite.url).then(() => toast.success("Ссылка скопирована"));
          }}><Copy />Копировать</Button>
          <Button onClick={onClose}>Готово</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}
