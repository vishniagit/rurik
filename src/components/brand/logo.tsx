import { cn } from "@/lib/utils";

/** Monogram «Р»: a stem and a bowl drawn as strokes on the accent tile. */
export function LogoMark({ className, title = "Рюрик" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} role="img" aria-label={title}>
      <rect width="32" height="32" rx="9" className="fill-primary" />
      <path
        d="M12.5 24V8h5.25a5 5 0 0 1 0 10H12.5"
        fill="none"
        className="stroke-primary-foreground"
        strokeWidth="3.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark />
      <span className="text-[15px] font-semibold tracking-tight">Рюрик</span>
    </span>
  );
}
