"use client";

import { useState, useTransition } from "react";
import { DatabaseBackup, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { StatusLine } from "@/components/app/status-badge";
import { formatSize } from "@/components/documents/doc-icon";
import { backupNow, saveBackupSettings } from "@/server/system/actions";

type S = { enabled: boolean; hour: number; keepDays: number; includeFiles: boolean; lastRun?: { ok: boolean; at: string; message: string } };

export function BackupsView({ settings, backups, dir }: { settings: S; backups: { name: string; dbSize: number; hasFiles: boolean; complete: boolean }[]; dir: string }) {
  const [v, setV] = useState(settings);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><DatabaseBackup className="size-5" />Резервное копирование</CardTitle>
          <CardDescription>База данных, все файлы и ключ шифрования — в {dir} на CompDeb</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <Switch id="bk-on" checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} />
              <FieldLabel htmlFor="bk-on">Делать копию каждую ночь</FieldLabel>
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="bk-hour">Время (по Москве), час</FieldLabel>
                <Input id="bk-hour" type="number" min={0} max={23} value={v.hour} onChange={(e) => setV({ ...v, hour: Number(e.target.value) })} className="max-w-28" />
              </Field>
              <Field>
                <FieldLabel htmlFor="bk-keep">Хранить, дней</FieldLabel>
                <Input id="bk-keep" type="number" min={1} max={365} value={v.keepDays} onChange={(e) => setV({ ...v, keepDays: Number(e.target.value) })} className="max-w-28" />
              </Field>
            </div>
            <Field orientation="horizontal">
              <Switch id="bk-files" checked={v.includeFiles} onCheckedChange={(x) => setV({ ...v, includeFiles: x })} />
              <div>
                <FieldLabel htmlFor="bk-files">Копировать файлы документов</FieldLabel>
                <FieldDescription>Снимки с жёсткими ссылками: неизменённые файлы не занимают места повторно.</FieldDescription>
              </div>
            </Field>
          </FieldGroup>
          {settings.lastRun ? <div className="mt-4"><StatusLine status={settings.lastRun} /></div> : null}
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button disabled={pending} onClick={() => start(async () => { const r = await saveBackupSettings({ enabled: v.enabled, hour: v.hour, keepDays: v.keepDays, includeFiles: v.includeFiles }); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
            {pending ? <Loader2 className="animate-spin" /> : null}Сохранить
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await backupNow(); toast.success(r.message ?? ""); })}>Создать копию сейчас</Button>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Копии</CardTitle>
          <CardDescription>Восстановление: <code className="text-xs">docker exec -i ryurik-dev-postgres-1 pg_restore -U ryurik -d ryurik --clean &lt; db.dump</code>, файлы — rsync из папки files обратно в хранилище (путь указан в «Хранилище и документы»).</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {backups.length === 0 ? <p className="text-muted-foreground">Копий пока нет</p> : backups.map((b) => (
            <div key={b.name} className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-muted/50" data-testid={`backup-${b.name}`}>
              <span className="font-mono text-xs">{b.name.replace("_", " ").replace(/(\d{2})(\d{2})$/, "$1:$2")}</span>
              <span className="text-muted-foreground">база {formatSize(b.dbSize)}{b.hasFiles ? " · файлы" : ""}</span>
              {!b.complete ? <span className="text-xs text-destructive">не завершена</span> : null}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
