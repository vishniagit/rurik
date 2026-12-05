import { cn } from "@/lib/utils";

/** Знак «Рюрик»: монограмма «Р» и золотая точка-печать на плитке акцентного цвета. Same drawing as scripts/gen-icons.mjs. */
export const MARK_STEM = "M11.5 24V8h6.25a5.25 5.25 0 0 1 0 10.5H11.5";

export function LogoMark({ className, title = "Рюрик" }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8 shrink-0", className)} role="img" aria-label={title}>
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <path d={MARK_STEM} fill="none" className="stroke-primary-foreground" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="22.6" cy="23.4" r="2" fill="#e0aa3e" />
    </svg>
  );
}

export function Logo({ className, size = "md" }: { className?: string; size?: "md" | "lg" }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <LogoMark className={size === "lg" ? "size-10" : undefined} />
      <span className="flex flex-col leading-none">
        <span className={cn("font-semibold tracking-tight", size === "lg" ? "text-xl" : "text-[15px]")}>Рюрик</span>
        <span className={cn("mt-1 font-medium tracking-wide text-muted-foreground", size === "lg" ? "text-xs" : "text-[10px]")}>консалтинг · CRM</span>
      </span>
    </span>
  );
}
