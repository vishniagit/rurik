"use client";

import { useState, useTransition } from "react";
import { BellRing, CheckCircle2, Loader2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TimeAgo } from "@/components/app/time-ago";
import { runAlertsNow, saveAlertSettings, sendTestAlert } from "@/server/system/actions";

type S = { enabled: boolean; telegram: boolean; push: boolean; diskMinPct: number; mailLagHours: number; workerDownMin: number; backupMaxAgeHours: number; failedJobsMax: number };
type Check = { id: string; ok: boolean; title: string; detail: string };
type Log = { at: string; id: string; title: string; detail: string; recovered: boolean; sent: number };

const CHECK_LABELS: Record<string, string> = {
  worker: "Фоновые задачи", app: "Приложение", backup: "Резервная копия", offsite: "Копия вне ноутбука", disk: "Место на диске",
  jobs: "Ошибки задач", ai: "Ключ Claude", tg: "Telegram-бот",
};

export function AlertsView({ settings, overview, adminsWithoutTelegram }: { settings: S; overview: { last: { at: string; checks: Check[] } | null; log: Log[] }; adminsWithoutTelegram: string[] }) {
  const [v, setV] = useState(settings);
  const [pending, start] = useTransition();
  const num = (k: keyof S) => (e: React.ChangeEvent<HTMLInputElement>) => setV({ ...v, [k]: Number(e.target.value) });
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><BellRing className="size-5" />Оповещения администраторам</CardTitle>
          <CardDescription>Каждые 5 минут Рюрик проверяет себя и пишет администраторам, если что-то сломалось, — и ещё раз, когда починилось.</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <Switch id="al-on" checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} />
              <FieldLabel htmlFor="al-on">Присылать оповещения</FieldLabel>
            </Field>
            <div className="flex flex-wrap gap-6">
              <Field orientation="horizontal"><Switch id="al-tg" checked={v.telegram} onCheckedChange={(x) => setV({ ...v, telegram: x })} /><FieldLabel htmlFor="al-tg">В Telegram</FieldLabel></Field>
              <Field orientation="horizontal"><Switch id="al-push" checked={v.push} onCheckedChange={(x) => setV({ ...v, push: x })} /><FieldLabel htmlFor="al-push">Push на устройства</FieldLabel></Field>
            </div>
            {adminsWithoutTelegram.length ? (
              <p className="text-sm text-muted-foreground">Без Telegram: {adminsWithoutTelegram.join(", ")} — подключите в Настройки → Профиль.</p>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-3">
              <Field><FieldLabel htmlFor="al-w">Воркер молчит, мин</FieldLabel><Input id="al-w" type="number" min={2} value={v.workerDownMin} onChange={num("workerDownMin")} /></Field>
              <Field><FieldLabel htmlFor="al-m">Почта не обновлялась, ч</FieldLabel><Input id="al-m" type="number" min={1} value={v.mailLagHours} onChange={num("mailLagHours")} /></Field>
              <Field><FieldLabel htmlFor="al-b">Копии нет дольше, ч</FieldLabel><Input id="al-b" type="number" min={6} value={v.backupMaxAgeHours} onChange={num("backupMaxAgeHours")} /></Field>
              <Field><FieldLabel htmlFor="al-d">Свободно на диске меньше, %</FieldLabel><Input id="al-d" type="number" min={1} value={v.diskMinPct} onChange={num("diskMinPct")} /></Field>
              <Field><FieldLabel htmlFor="al-j">Задач с ошибкой больше</FieldLabel><Input id="al-j" type="number" min={1} value={v.failedJobsMax} onChange={num("failedJobsMax")} /></Field>
            </div>
            <FieldDescription>Ключи Claude и бота проверяются раз в час (без расхода токенов).</FieldDescription>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button disabled={pending} onClick={() => start(async () => { const r = await saveAlertSettings(v); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
            {pending ? <Loader2 className="animate-spin" /> : null}Сохранить
          </Button>
          <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await runAlertsNow(); toast.success(r.message ?? ""); })}>Проверить сейчас</Button>
          <Button variant="outline" disabled={pending} onClick={() => start(async () => { const r = await sendTestAlert(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>Тестовое оповещение</Button>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Последняя проверка</CardTitle>
          <CardDescription>{overview.last ? <>Проверено <TimeAgo date={overview.last.at} /></> : "Проверок ещё не было"}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1.5 text-sm">
          {overview.last?.checks.map((c) => (
            <div key={c.id} className="flex items-start gap-2" data-testid={`check-${c.id}`}>
              {c.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="в порядке" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="проблема" />}
              <div className="min-w-0">
                <span className="font-medium">{CHECK_LABELS[c.id] ?? c.id.replace(/^mail:/, "Почта ")}</span>
                {!c.ok ? <p className="text-muted-foreground">{c.detail}</p> : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
      {overview.log.length ? (
        <Card>
          <CardHeader><CardTitle>Журнал оповещений</CardTitle></CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {overview.log.map((l, i) => (
              <div key={i} className="flex flex-wrap gap-x-3">
                <span className="text-muted-foreground"><TimeAgo date={l.at} /></span>
                <span className={l.recovered ? "text-success" : ""}>{l.recovered ? "✓ " : ""}{l.title}</span>
                {!l.recovered ? <span className="text-muted-foreground">{l.detail}</span> : null}
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
