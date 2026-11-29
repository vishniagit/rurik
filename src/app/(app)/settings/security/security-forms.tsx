"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { Check, Copy, Download, Loader2, LogOut, MonitorSmartphone, ShieldCheck, ShieldOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TimeAgo } from "@/components/app/time-ago";
import { authClient } from "@/lib/auth/client";
import { revokeOtherSessions, revokeSession, saveScopePolicy, saveSecurityPolicy, twoFactorChanged } from "@/server/security-actions";

function BackupCodes({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState(false);
  const text = codes.join("\n");
  return (
    <div className="grid gap-2">
      <p className="text-sm">Резервные коды — если телефон потеряется. Каждый действует один раз. <b>Сохраните их сейчас</b>: больше они не покажутся.</p>
      <ul className="grid grid-cols-2 gap-1 rounded-lg border bg-muted/40 p-3 font-mono text-sm sm:grid-cols-5" data-testid="backup-codes">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ul>
      <div className="flex gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => { void navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
          {copied ? <Check /> : <Copy />}Скопировать
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([`Рюрик — резервные коды входа\n\n${text}\n`], { type: "text/plain" }));
          a.download = "ryurik-backup-codes.txt";
          a.click();
        }}>
          <Download />Скачать
        </Button>
      </div>
    </div>
  );
}

export function TwoFactorCard({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [stage, setStage] = useState<"idle" | "password" | "scan" | "codes" | "disable" | "regen">("idle");
  const [error, setError] = useState<string | null>(null);
  const [qr, setQr] = useState<{ img: string; secret: string } | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [pending, start] = useTransition();

  const begin = (form: FormData) => start(async () => {
    setError(null);
    const { data, error } = await authClient.twoFactor.enable({ password: String(form.get("password") ?? ""), method: "totp" });
    if (error || !data || !("totpURI" in data)) { setError(error?.status === 400 || error?.status === 401 ? "Неверный пароль" : error?.message ?? "Не удалось"); return; }
    const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
    setQr({ img: await QRCode.toDataURL(data.totpURI, { margin: 1, width: 220 }), secret });
    setCodes(data.backupCodes);
    setStage("scan");
  });
  const confirm = (form: FormData) => start(async () => {
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code: String(form.get("code") ?? "").replace(/\s/g, "") });
    if (error) { setError("Код не подошёл. Проверьте, что время на телефоне точное."); return; }
    await twoFactorChanged(true);
    toast.success("Двухфакторный вход включён");
    setStage("codes");
  });
  const disable = (form: FormData) => start(async () => {
    setError(null);
    const { error } = await authClient.twoFactor.disable({ password: String(form.get("password") ?? "") });
    if (error) { setError("Неверный пароль"); return; }
    await twoFactorChanged(false);
    toast.success("Двухфакторный вход выключен");
    setStage("idle");
    router.refresh();
  });
  const regen = (form: FormData) => start(async () => {
    setError(null);
    const { data, error } = await authClient.twoFactor.generateBackupCodes({ password: String(form.get("password") ?? "") });
    if (error || !data) { setError("Неверный пароль"); return; }
    setCodes(data.backupCodes);
    setStage("codes");
  });

  const passwordForm = (action: (f: FormData) => void, label: string, destructive = false) => (
    <form action={action} className="grid max-w-sm gap-3">
      <Field>
        <FieldLabel htmlFor="tf-pass">Текущий пароль</FieldLabel>
        <Input id="tf-pass" name="password" type="password" autoComplete="current-password" required autoFocus />
      </Field>
      {error ? <FieldError role="alert">{error}</FieldError> : null}
      <div className="flex gap-2">
        <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}{label}</Button>
        <Button type="button" variant="ghost" onClick={() => { setStage("idle"); setError(null); }}>Отмена</Button>
      </div>
    </form>
  );

  if (stage === "password") return passwordForm(begin, "Продолжить");
  if (stage === "disable") return passwordForm(disable, "Выключить", true);
  if (stage === "regen") return passwordForm(regen, "Создать новые коды");
  if (stage === "scan" && qr) {
    return (
      <div className="grid gap-4 sm:grid-cols-[auto_1fr]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr.img} alt="QR-код для приложения-аутентификатора" width={220} height={220} className="rounded-lg border bg-white p-1" />
        <form action={confirm} className="grid content-start gap-3">
          <p className="text-sm">1. Откройте приложение-аутентификатор и отсканируйте QR-код.<br />Не сканируется — введите ключ вручную:</p>
          <code className="w-fit rounded bg-muted px-2 py-1 text-xs break-all" data-testid="totp-secret">{qr.secret}</code>
          <FieldGroup className="max-w-xs">
            <Field>
              <FieldLabel htmlFor="tf-code">2. Код из приложения</FieldLabel>
              <Input id="tf-code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={7} required className="font-mono tracking-widest" />
            </Field>
          </FieldGroup>
          {error ? <FieldError role="alert">{error}</FieldError> : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Включить</Button>
            <Button type="button" variant="ghost" onClick={() => setStage("idle")}>Отмена</Button>
          </div>
        </form>
      </div>
    );
  }
  if (stage === "codes") {
    return (
      <div className="grid gap-3">
        <BackupCodes codes={codes} />
        <Button className="w-fit" onClick={() => { setStage("idle"); router.refresh(); }}>Я сохранил коды</Button>
      </div>
    );
  }
  return enabled ? (
    <div className="flex flex-wrap items-center gap-3">
      <span className="flex items-center gap-2 text-sm font-medium text-success"><ShieldCheck className="size-5" />Включён</span>
      <Button variant="outline" size="sm" onClick={() => setStage("regen")}>Новые резервные коды</Button>
      <Button variant="ghost" size="sm" onClick={() => setStage("disable")}><ShieldOff />Выключить</Button>
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-sm text-muted-foreground">Выключен</span>
      <Button onClick={() => setStage("password")}><ShieldCheck />Включить</Button>
    </div>
  );
}

type Sess = { id: string; label: string; ip: string | null; lastSeen: string; current: boolean };

export function SessionsList({ sessions }: { sessions: Sess[] }) {
  const [pending, start] = useTransition();
  const others = sessions.filter((s) => !s.current).length;
  return (
    <div className="grid gap-3">
      <ul className="grid gap-1">
        {sessions.map((s) => (
          <li key={s.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
            <MonitorSmartphone className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{s.label}{s.current ? <span className="ml-2 text-xs font-normal text-primary">это устройство</span> : null}</div>
              <div className="text-xs text-muted-foreground">{s.ip ?? "IP неизвестен"} · активность <TimeAgo date={s.lastSeen} /></div>
            </div>
            {!s.current ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => { const r = await revokeSession(s.id); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
                Отключить
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      {others ? (
        <Button variant="outline" className="w-fit" disabled={pending} onClick={() => start(async () => { const r = await revokeOtherSessions(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
          <LogOut />Выйти на всех других устройствах
        </Button>
      ) : null}
    </div>
  );
}

export function PolicySwitch({ required, ownClientsOnly }: { required: boolean; ownClientsOnly: boolean }) {
  const [v, setV] = useState(required);
  const [own, setOwn] = useState(ownClientsOnly);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-5">
    <Field orientation="horizontal">
      <Switch id="req2fa" checked={v} disabled={pending} onCheckedChange={(x) => start(async () => { const r = await saveSecurityPolicy(x); if (r.ok) { setV(x); toast.success(r.message ?? ""); } })} />
      <div>
        <FieldLabel htmlFor="req2fa">Обязательный двухфакторный вход для всех</FieldLabel>
        <FieldDescription>Без него сотрудник сможет открыть только эту страницу, чтобы включить защиту.</FieldDescription>
      </div>
    </Field>
    <Field orientation="horizontal">
      <Switch id="ownclients" checked={own} disabled={pending} onCheckedChange={(x) => start(async () => { const r = await saveScopePolicy(x); if (r.ok) { setOwn(x); toast.success(r.message ?? ""); } else toast.error(r.error ?? ""); })} />
      <div>
        <FieldLabel htmlFor="ownclients">Менеджер видит только своих клиентов</FieldLabel>
        <FieldDescription>Клиенты, где он ответственный, их сделки, задачи, документы, счета, чаты и переписка с ними — везде: в списках, карточках, поиске, помощнике и при изменении. Итоговые отчёты и сводка воронки остаются общими. Администраторы и наблюдатели видят всё.</FieldDescription>
      </div>
    </Field>
    </div>
  );
}
