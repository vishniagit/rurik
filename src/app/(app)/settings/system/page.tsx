import type { Metadata } from "next";
import { Activity, Cpu, Database, HardDrive, Mail } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { formatSize } from "@/components/documents/doc-icon";
import { systemStatus } from "@/server/system/status";
import { RetryFailed } from "./retry";
import { getSetting } from "@/lib/settings/store";
import { ShowLaunchChecklist } from "./launch-toggle";

export const metadata: Metadata = { title: "Состояние системы" };
const JOB_LABELS: Record<string, string> = {
  "document.process": "Распознавание документа", "mail.sync": "Синхронизация почты", "inbox.analyze": "AI-разбор", "telegram.notify": "Уведомление Telegram",
  "telegram.inboxResult": "Ответ бота", "reminders.tick": "Напоминания", "backup.run": "Резервная копия",
};

export default async function SystemPage() {
  await requireRole("admin");
  const s = await systemStatus();
  const dot = (ok: boolean) => <span className={`inline-block size-2.5 rounded-full ${ok ? "bg-success" : "bg-destructive"}`} aria-hidden />;
  const launch = await getSetting("onboarding");
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {launch.value.dismissed ? <div className="md:col-span-2"><ShowLaunchChecklist /></div> : null}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Cpu className="size-5" />Службы</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="flex items-center gap-2">{dot(true)}Веб-приложение — работает</div>
          <div className="flex items-center gap-2">{dot(!!s.worker?.alive)}Фоновый обработчик — {s.worker?.alive ? "работает" : s.worker ? `нет сигнала с ${formatDateTime(s.worker.at)}` : "не запущен"}</div>
          <div className="flex items-center gap-2">{dot(s.worker?.telegram !== "error")}Telegram-бот — {s.worker?.telegram === "running" ? "на связи" : s.worker?.telegram === "off" ? "не настроен" : s.worker?.telegram ?? "—"}</div>
          <p className="text-xs text-muted-foreground">Node {s.versions.node} · версия {s.versions.commit} · {s.versions.appUrl}</p>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><HardDrive className="size-5" />Хранилище</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="flex items-center gap-2"><Database className="size-4 text-muted-foreground" />База данных: {s.dbSize}</div>
          {s.disk ? (
            <>
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((1 - s.disk.free / s.disk.total) * 100)}%` }} /></div>
              <div className="text-xs text-muted-foreground">Свободно {formatSize(s.disk.free)} из {formatSize(s.disk.total)}</div>
            </>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-base"><Activity className="size-5" />Очередь задач</CardTitle>
          {s.counts.failed ? <RetryFailed /> : null}</CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg bg-muted/50 p-2"><div className="text-lg font-semibold tabular">{(s.counts.waiting ?? 0) + (s.counts.delayed ?? 0)}</div><div className="text-xs text-muted-foreground">в очереди</div></div>
            <div className="rounded-lg bg-muted/50 p-2"><div className="text-lg font-semibold tabular">{s.counts.active ?? 0}</div><div className="text-xs text-muted-foreground">выполняются</div></div>
            <div className="rounded-lg bg-muted/50 p-2"><div className={`text-lg font-semibold tabular ${s.counts.failed ? "text-destructive" : ""}`}>{s.counts.failed ?? 0}</div><div className="text-xs text-muted-foreground">с ошибкой</div></div>
          </div>
          {s.failed.map((f) => (
            <div key={f.id} className="rounded-lg border border-destructive/20 p-2 text-xs">
              <div className="font-medium">{JOB_LABELS[f.name] ?? f.name}{f.at ? ` · ${formatDateTime(f.at)}` : ""}</div>
              <div className="truncate text-muted-foreground">{f.reason}</div>
            </div>
          ))}
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Mail className="size-5" />Почта</CardTitle></CardHeader>
        <CardContent className="grid gap-1.5 text-sm">
          {s.mail.length === 0 ? <p className="text-muted-foreground">Ящики не подключены</p> : s.mail.map((m) => (
            <div key={m.email + m.folder} className="flex items-center gap-2">
              {dot(!m.error)}<span className="truncate">{m.email} · {m.folder}</span>
              <span className="ml-auto shrink-0 text-xs text-muted-foreground">{m.error ? "ошибка" : m.syncedAt ? formatDateTime(m.syncedAt) : "—"}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
