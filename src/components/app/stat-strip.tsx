import Link from "next/link";
import { cn } from "@/lib/utils";

export type Stat = { href: string; icon: React.ElementType; label: string; value: React.ReactNode; hint?: string; tone?: "bad" | "good" };

/** Key numbers in one hairline-divided strip (the «деловой» style): label, number, short hint; each cell is a link. */
export function StatStrip({ items, className }: { items: Stat[]; className?: string }) {
  const cols = items.length >= 5 ? "lg:grid-cols-5" : items.length === 4 ? "lg:grid-cols-4" : "lg:grid-cols-3";
  return (
    <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)] max-lg:[&>*:last-child:nth-child(odd)]:col-span-2", cols, className)}>
      {items.map((t) => (
        <Link key={t.label} href={t.href} className="group min-w-0 bg-card px-3 py-2.5 outline-none sm:px-4 sm:py-3 transition-colors hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <t.icon className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" />
            <span className="truncate">{t.label}</span>
          </div>
          <div className="mt-1 truncate text-lg leading-tight font-semibold tracking-tight tabular sm:mt-1.5 sm:text-[1.375rem]">{t.value}</div>
          {t.hint ? <div className={cn("truncate text-xs", t.tone === "bad" ? "font-medium text-destructive" : t.tone === "good" ? "text-success" : "text-muted-foreground")}>{t.hint}</div> : null}
        </Link>
      ))}
    </div>
  );
}
