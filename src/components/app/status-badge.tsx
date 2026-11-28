import { CircleAlert, CircleCheck, CircleDashed } from "lucide-react";
import { cn } from "@/lib/utils";

export type Status = { ok: boolean; at: string; message: string } | null | undefined;

const timeFmt = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Moscow" });

export function StatusBadge({ status, configured }: { status: Status; configured: boolean }) {
  const kind = !configured ? "none" : !status ? "unknown" : status.ok ? "ok" : "error";
  const label = { none: "Не настроено", unknown: "Не проверено", ok: "Работает", error: "Ошибка" }[kind];
  const Icon = kind === "ok" ? CircleCheck : kind === "error" ? CircleAlert : CircleDashed;
  return (
    <span
      data-testid="status-badge"
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium",
        kind === "ok" && "border-success/30 bg-success/10 text-success",
        kind === "error" && "border-destructive/30 bg-destructive/10 text-destructive",
        (kind === "none" || kind === "unknown") && "text-muted-foreground",
      )}
    >
      <Icon className="size-3.5" />
      {label}
    </span>
  );
}

export function StatusLine({ status }: { status: Status }) {
  if (!status) return null;
  return (
    <div
      role="status"
      className={cn(
        "flex gap-2 rounded-lg border px-3 py-2 text-sm",
        status.ok ? "border-success/30 bg-success/5" : "border-destructive/30 bg-destructive/5",
      )}
    >
      {status.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />}
      <div className="min-w-0">
        <p className="text-pretty">{status.message}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">Проверено {timeFmt.format(new Date(status.at))}</p>
      </div>
    </div>
  );
}

export function Steps({ children }: { children: React.ReactNode }) {
  return <ol className="grid list-decimal gap-1.5 pl-5 text-sm text-muted-foreground marker:text-foreground/60 [&_a]:font-medium [&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline [&_b]:font-medium [&_b]:text-foreground">{children}</ol>;
}
