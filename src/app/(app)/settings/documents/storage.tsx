"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { HardDrive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatSize } from "@/components/documents/doc-icon";
import { findClientsForAll, saveFilingSettings, saveStorageLimits, startStorageMove } from "@/server/documents/actions";

type Result = { ok: boolean; message?: string; error?: string };
const sel = "h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  return { pending, run, refresh: () => router.refresh() };
}

export function StorageCard({ stats, move }: {
  stats: { files: number; bytes: number; dir: string; online: boolean; free: number | null; total: number | null };
  move: { state: "idle" | "running" | "done" | "failed"; target?: string; message?: string };
}) {
  const { pending, run, refresh } = useRun();
  const [target, setTarget] = useState("");
  const used = stats.total && stats.free !== null ? (stats.total - stats.free) / stats.total : null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><HardDrive className="size-5" />Хранилище</CardTitle>
        <CardDescription>Файлы лежат на CompDeb в <code className="font-mono" data-testid="storage-dir">{stats.dir}</code></CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        {!stats.online ? <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-destructive">Хранилище недоступно: проверьте, подключён ли диск. Новые файлы не принимаются.</p> : null}
        <div>Файлов (с версиями): {stats.files} · {formatSize(stats.bytes)}</div>
        {used !== null ? (
          <div className="grid gap-1.5">
            <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(used * 100)}%` }} /></div>
            <div className="text-xs text-muted-foreground">Свободно на диске: {formatSize(stats.free!)} из {formatSize(stats.total!)}. Предупреждение о нехватке места настраивается в «Оповещениях».</div>
          </div>
        ) : null}
        <form className="grid gap-2 border-t pt-3" onSubmit={(e) => {
          e.preventDefault();
          if (confirm(`Перенести все файлы в ${target}? Старая копия останется на месте.`)) run(() => startStorageMove(target));
        }}>
          <label htmlFor="move-to" className="font-medium">Перенести файлы в другую папку или на другой диск</label>
          <div className="flex flex-wrap gap-2">
            <Input id="move-to" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="/mnt/disk/ryurik" className="max-w-md flex-1 font-mono" />
            <Button type="submit" variant="outline" disabled={pending || !target.trim() || move.state === "running"}>Перенести</Button>
          </div>
          <p className="text-xs text-muted-foreground">Папка должна быть пустой, в /srv, /mnt, /media или домашней. Сначала всё копируется и сверяется, только потом переключается.</p>
          {move.state !== "idle" ? (
            <p role="status" className={move.state === "failed" ? "text-destructive" : "text-muted-foreground"} data-testid="move-state">
              {move.state === "running" ? <Loader2 className="mr-1 inline size-3.5 animate-spin" /> : null}{move.message}
              {move.state === "running" ? <Button type="button" variant="link" size="sm" onClick={refresh}>Обновить</Button> : null}
            </p>
          ) : null}
        </form>
      </CardContent>
    </Card>
  );
}

export function FilingSettings({ settings }: { settings: { autoLink: boolean; summaries: boolean; autoLinkConfidence: number; categories: string[] } }) {
  const { pending, run } = useRun();
  const [s, setS] = useState(settings);
  const [categories, setCategories] = useState(settings.categories.join("\n"));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Папки клиентов и автопривязка</CardTitle>
        <CardDescription>У каждого клиента своя папка. Новый файл система сама относит к клиенту по ИНН, почте, телефону и названию в тексте, а если этого мало — по сводке от Claude.</CardDescription>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field orientation="horizontal"><Switch id="fl-auto" checked={s.autoLink} onCheckedChange={(x) => setS({ ...s, autoLink: x })} /><FieldLabel htmlFor="fl-auto">Привязывать файлы к клиентам автоматически</FieldLabel></Field>
          <Field orientation="horizontal"><Switch id="fl-sum" checked={s.summaries} onCheckedChange={(x) => setS({ ...s, summaries: x })} /><div><FieldLabel htmlFor="fl-sum">Составлять сводку и выбирать подпапку через Claude</FieldLabel><FieldDescription>Нужен ключ Claude; на каждый файл с текстом уходит один запрос.</FieldDescription></div></Field>
          <Field>
            <FieldLabel htmlFor="fl-conf">Привязывать без вопроса, когда Claude уверен не меньше</FieldLabel>
            <select id="fl-conf" className={`${sel} max-w-40`} value={String(s.autoLinkConfidence)} onChange={(e) => setS({ ...s, autoLinkConfidence: Number(e.target.value) })}>
              {[0.7, 0.8, 0.85, 0.9, 0.95].map((v) => <option key={v} value={v}>{Math.round(v * 100)}%</option>)}
            </select>
            <FieldDescription>Если уверенности меньше, файл попадает в «Подсказки» и ждёт вашего решения.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="fl-cat">Подпапки в папке клиента (по одной в строке)</FieldLabel>
            <Textarea id="fl-cat" rows={6} value={categories} onChange={(e) => setCategories(e.target.value)} className="max-w-md" />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending} onClick={() => run(() => saveFilingSettings({ ...s, categories: categories.split("\n").map((x) => x.trim()).filter(Boolean) }))}>Сохранить раскладку</Button>
            <Button variant="outline" disabled={pending} onClick={() => run(() => findClientsForAll())}>Разобрать файлы без клиента</Button>
          </div>
        </FieldGroup>
      </CardContent>
    </Card>
  );
}

export function LimitSettings({ settings, users }: {
  settings: { userQuotaMb: number; totalQuotaGb: number; trashDays: number; quotas: Record<string, number> };
  users: { id: string; name: string; used: number }[];
}) {
  const { pending, run } = useRun();
  const [common, setCommon] = useState(String(settings.userQuotaMb));
  const [total, setTotal] = useState(String(settings.totalQuotaGb));
  const [days, setDays] = useState(String(settings.trashDays));
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(settings.quotas).map(([k, v]) => [k, String(v)])));
  return (
    <Card>
      <CardHeader><CardTitle>Лимиты и корзина</CardTitle><CardDescription>0 — без ограничения. Счета и вложения из почты принимаются всегда.</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field><FieldLabel htmlFor="lm-user">Лимит сотрудника, МБ</FieldLabel><Input id="lm-user" type="number" min={0} value={common} onChange={(e) => setCommon(e.target.value)} /></Field>
          <Field><FieldLabel htmlFor="lm-total">Общий лимит, ГБ</FieldLabel><Input id="lm-total" type="number" min={0} value={total} onChange={(e) => setTotal(e.target.value)} /></Field>
          <Field><FieldLabel htmlFor="lm-trash">Хранить в корзине, дней</FieldLabel><Input id="lm-trash" type="number" min={0} value={days} onChange={(e) => setDays(e.target.value)} /></Field>
        </div>
        <ul className="grid gap-2">
          {users.map((u) => (
            <li key={u.id} className="flex flex-wrap items-center gap-3 text-sm">
              <span className="min-w-0 flex-1 truncate">{u.name}</span>
              <span className="text-muted-foreground tabular">занято {formatSize(u.used)}</span>
              <Input aria-label={`Личный лимит, МБ: ${u.name}`} type="number" min={0} placeholder="общий" className="w-28" value={own[u.id] ?? ""} onChange={(e) => setOwn({ ...own, [u.id]: e.target.value })} />
            </li>
          ))}
        </ul>
        <Button className="w-fit" disabled={pending} onClick={() => run(() => saveStorageLimits({
          userQuotaMb: Number(common || 0), totalQuotaGb: Number(total || 0), trashDays: Number(days || 0),
          quotas: Object.fromEntries(Object.entries(own).filter(([, v]) => v !== "").map(([k, v]) => [k, Number(v)])),
        }))}>Сохранить лимиты</Button>
      </CardContent>
    </Card>
  );
}
