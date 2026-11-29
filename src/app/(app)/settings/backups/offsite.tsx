"use client";

import { useState, useTransition } from "react";
import { Check, Copy, CloudUpload, KeyRound, Loader2, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { StatusLine } from "@/components/app/status-badge";
import { formatSize } from "@/components/documents/doc-icon";
import { backupKey, checkOffsiteNow, saveOffsiteSettings } from "@/server/system/actions";

type Status = { ok: boolean; at: string; message: string };
export type OffsiteValue = {
  enabled: boolean; type: "sftp" | "s3" | "local"; host: string; port: number; user: string; path: string; jump: string;
  s3Endpoint: string; s3Bucket: string; s3Prefix: string; localPath: string;
  keepDaily: number; keepWeekly: number; keepMonthly: number;
  lastRun?: Status; lastCheck?: Status; snapshots?: number; repoSize?: number;
};

const TYPES = [
  { id: "sftp", label: "Сервер по SSH" },
  { id: "s3", label: "Облако S3" },
  { id: "local", label: "Папка / диск" },
] as const;

function genPassword() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const s = Array.from(bytes, (b) => abc[b % abc.length]).join("");
  return s.match(/.{1,6}/g)!.join("-");
}

export function OffsiteCard({ initial, hasPassword, hasS3Keys }: { initial: OffsiteValue; hasPassword: boolean; hasS3Keys: boolean }) {
  const [v, setV] = useState(initial);
  const [password, setPassword] = useState("");
  const [s3, setS3] = useState({ access: "", secret: "" });
  const [pubKey, setPubKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, start] = useTransition();
  const num = (k: keyof OffsiteValue) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value) });
  const str = (k: keyof OffsiteValue) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: e.target.value });

  const save = () => start(async () => {
    const r = await saveOffsiteSettings({
      enabled: v.enabled, type: v.type, host: v.host, port: v.port, user: v.user, path: v.path, jump: v.jump ?? "", s3Endpoint: v.s3Endpoint, s3Bucket: v.s3Bucket,
      s3Prefix: v.s3Prefix, localPath: v.localPath, keepDaily: v.keepDaily, keepWeekly: v.keepWeekly, keepMonthly: v.keepMonthly,
      resticPassword: password || undefined, s3AccessKey: s3.access || undefined, s3SecretKey: s3.secret || undefined,
    });
    if (r.ok) { setPassword(""); setS3({ access: "", secret: "" }); }
    (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><CloudUpload className="size-5" />Копия вне ноутбука</CardTitle>
        <CardDescription>После ночной копии база и файлы отправляются на другой сервер в зашифрованном виде (restic). Если с CompDeb что-то случится, данные останутся.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal">
            <Switch id="os-on" checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} />
            <FieldLabel htmlFor="os-on">Отправлять копию каждую ночь</FieldLabel>
          </Field>
          <div role="radiogroup" aria-label="Куда отправлять" className="flex flex-wrap gap-2">
            {TYPES.map((t) => (
              <Button key={t.id} type="button" role="radio" aria-checked={v.type === t.id} variant={v.type === t.id ? "default" : "outline"} size="sm" onClick={() => setV({ ...v, type: t.id })}>
                {t.label}
              </Button>
            ))}
          </div>
          {v.type === "sftp" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
                <Field><FieldLabel htmlFor="os-host">Сервер</FieldLabel><Input id="os-host" value={v.host} onChange={str("host")} placeholder="10.77.0.1" /></Field>
                <Field><FieldLabel htmlFor="os-port">Порт</FieldLabel><Input id="os-port" type="number" value={v.port} onChange={num("port")} /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field><FieldLabel htmlFor="os-user">Пользователь</FieldLabel><Input id="os-user" value={v.user} onChange={str("user")} /></Field>
                <Field><FieldLabel htmlFor="os-path">Папка на сервере</FieldLabel><Input id="os-path" value={v.path} onChange={str("path")} /></Field>
              </div>
              <Field>
                <FieldLabel htmlFor="os-jump">Через промежуточный сервер (необязательно)</FieldLabel>
                <Input id="os-jump" value={v.jump ?? ""} onChange={str("jump")} placeholder="пользователь@адрес" />
                <FieldDescription>Если сервер копий виден только из офисной сети — через какой компьютер к нему идти.</FieldDescription>
              </Field>
              <div className="grid gap-2 rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <KeyRound className="size-4 text-muted-foreground" aria-hidden />
                  <span>Ключ доступа: добавьте его в <code className="text-xs">~/.ssh/authorized_keys</code> пользователя на сервере копий (и на промежуточном сервере, если он указан).</span>
                  <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => start(async () => { const r = await backupKey(); if (r.key) setPubKey(r.key); else toast.error(r.error ?? ""); })}>
                    Показать ключ
                  </Button>
                </div>
                {pubKey ? (
                  <div className="flex items-start gap-2">
                    <code className="min-w-0 flex-1 rounded bg-background p-2 text-xs break-all" data-testid="offsite-pubkey">{pubKey}</code>
                    <Button type="button" variant="ghost" size="icon" aria-label="Скопировать ключ" onClick={() => { void navigator.clipboard?.writeText(pubKey); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
                      {copied ? <Check /> : <Copy />}
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          ) : v.type === "s3" ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field><FieldLabel htmlFor="os-s3e">Адрес S3</FieldLabel><Input id="os-s3e" value={v.s3Endpoint} onChange={str("s3Endpoint")} /><FieldDescription>Яндекс Облако, VK Cloud, Selectel и др.</FieldDescription></Field>
                <Field><FieldLabel htmlFor="os-s3b">Бакет</FieldLabel><Input id="os-s3b" value={v.s3Bucket} onChange={str("s3Bucket")} /></Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <Field><FieldLabel htmlFor="os-s3p">Папка в бакете</FieldLabel><Input id="os-s3p" value={v.s3Prefix} onChange={str("s3Prefix")} /></Field>
                <Field><FieldLabel htmlFor="os-s3a">Ключ доступа</FieldLabel><Input id="os-s3a" value={s3.access} onChange={(e) => setS3({ ...s3, access: e.target.value })} placeholder={hasS3Keys ? "сохранён — не менять" : ""} autoComplete="off" /></Field>
                <Field><FieldLabel htmlFor="os-s3s">Секретный ключ</FieldLabel><Input id="os-s3s" type="password" value={s3.secret} onChange={(e) => setS3({ ...s3, secret: e.target.value })} placeholder={hasS3Keys ? "сохранён — не менять" : ""} autoComplete="new-password" /></Field>
              </div>
            </>
          ) : (
            <Field><FieldLabel htmlFor="os-local">Папка</FieldLabel><Input id="os-local" value={v.localPath} onChange={str("localPath")} placeholder="/media/usb-backup/ryurik" /><FieldDescription>Например, подключённый внешний диск или сетевая папка.</FieldDescription></Field>
          )}
          <Field>
            <FieldLabel htmlFor="os-pass">Пароль копий</FieldLabel>
            <div className="flex gap-2">
              <Input id="os-pass" type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={hasPassword ? "сохранён — не менять" : "не короче 12 символов"} autoComplete="off" className="font-mono" />
              <Button type="button" variant="outline" onClick={() => setPassword(genPassword())}><Wand2 />Придумать</Button>
            </div>
            <FieldDescription>Им шифруются копии. <b>Запишите его вне этого компьютера</b> (менеджер паролей, бумага в сейфе): без пароля копию не восстановить. Показывается только сейчас, при вводе.</FieldDescription>
          </Field>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field><FieldLabel htmlFor="os-kd">Ежедневных хранить</FieldLabel><Input id="os-kd" type="number" min={1} value={v.keepDaily} onChange={num("keepDaily")} /></Field>
            <Field><FieldLabel htmlFor="os-kw">Еженедельных</FieldLabel><Input id="os-kw" type="number" min={0} value={v.keepWeekly} onChange={num("keepWeekly")} /></Field>
            <Field><FieldLabel htmlFor="os-km">Ежемесячных</FieldLabel><Input id="os-km" type="number" min={0} value={v.keepMonthly} onChange={num("keepMonthly")} /></Field>
          </div>
        </FieldGroup>
        <div className="mt-4 grid gap-2 text-sm">
          {initial.lastRun ? <StatusLine status={initial.lastRun} /> : null}
          {initial.lastCheck ? <StatusLine status={initial.lastCheck} /> : null}
          {initial.snapshots ? <p className="text-muted-foreground">В хранилище снимков: {initial.snapshots}{initial.repoSize ? ` · ${formatSize(initial.repoSize)}` : ""}</p> : null}
        </div>
      </CardContent>
      <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
        <Button disabled={pending} onClick={save}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
        <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await checkOffsiteNow(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
          Проверить хранилище
        </Button>
      </CardFooter>
    </Card>
  );
}
