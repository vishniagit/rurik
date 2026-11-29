import { FileCheck2, FileSignature, FileText, Receipt } from "lucide-react";
import { invoiceState, STATUS_LABELS } from "@/lib/billing/calc";
import { cn } from "@/lib/utils";

const TONE: Record<string, string> = {
  draft: "text-muted-foreground",
  sent: "border-info/30 bg-info/10 text-info",
  partial: "border-warning/40 bg-warning/10 text-[color-mix(in_oklch,var(--warning),var(--foreground)_35%)]",
  paid: "border-success/30 bg-success/10 text-success",
  signed: "border-success/30 bg-success/10 text-success",
  cancelled: "text-muted-foreground line-through",
  overdue: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function BillingStatusBadge({ kind, status, dueDate, total, paidTotal, className }: {
  kind: string; status: string; dueDate: string | null; total: string | number; paidTotal: string | number; className?: string;
}) {
  const state = invoiceState({ kind, status, dueDate, total: Number(total), paidTotal: Number(paidTotal) });
  const label = state === "overdue" ? "Просрочен" : STATUS_LABELS[state as keyof typeof STATUS_LABELS] ?? state;
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap", TONE[state], className)}>{label}</span>;
}

export const KIND_ICONS = { quote: FileText, invoice: Receipt, act: FileCheck2, contract: FileSignature } as const;
