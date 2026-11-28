import { CLIENT_STATUSES, STAGE_COLORS, type ClientStatus, type StageColor } from "@/lib/crm/constants";
import { cn } from "@/lib/utils";

const TONES = {
  info: "border-info/30 bg-info/10 text-info",
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/40 bg-warning/10 text-[color-mix(in_oklch,var(--warning),var(--foreground)_35%)]",
  muted: "text-muted-foreground",
} as const;

export function ClientStatusBadge({ status, className }: { status: ClientStatus; className?: string }) {
  const s = CLIENT_STATUSES[status];
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONES[s.tone], className)}>{s.label}</span>;
}

export function StageDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("inline-block size-2.5 shrink-0 rounded-full", className)} style={{ background: (STAGE_COLORS[color as StageColor] ?? STAGE_COLORS.slate).dot }} />;
}

export function StageBadge({ name, color }: { name: string; color: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap">
      <StageDot color={color} />
      {name}
    </span>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return <span className="inline-flex items-center rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{children}</span>;
}
