import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Loading placeholders shaped like the page that is coming (Next `loading.tsx`). Announced once to screen readers
 * («Загрузка…»); the shimmer stops for people who asked the system for less motion.
 */
function Busy({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={cn("mx-auto flex w-full max-w-6xl flex-col gap-5", className)}>
      <span className="sr-only">Загрузка…</span>
      {children}
    </div>
  );
}

const Line = ({ className }: { className?: string }) => <Skeleton className={cn("h-3.5", className)} />;

function Header({ action = true }: { action?: boolean }) {
  return (
    <div className="flex items-end justify-between gap-3">
      <div className="grid gap-2"><Skeleton className="h-6 w-44" /><Line className="w-72 max-w-[70vw]" /></div>
      {action ? <Skeleton className="h-9 w-28" /> : null}
    </div>
  );
}

function Strip({ n = 5 }: { n?: number }) {
  return (
    <div className={cn("grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)]", n >= 5 ? "lg:grid-cols-5" : "lg:grid-cols-4")}>
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="grid gap-2 bg-card px-4 py-3"><Line className="w-24" /><Skeleton className="h-6 w-16" /><Line className="w-20" /></div>
      ))}
    </div>
  );
}

function Rows({ n = 8, avatar = true }: { n?: number; avatar?: boolean }) {
  return (
    <div className="overflow-hidden rounded-lg bg-card shadow-[var(--shadow-hairline)]">
      <div className="h-9 border-b bg-muted/60" />
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="flex items-center gap-3 border-b px-3 py-3 last:border-0">
          {avatar ? <Skeleton className="size-8 shrink-0 rounded-lg" /> : null}
          <div className="grid flex-1 gap-1.5"><Line className={i % 3 === 0 ? "w-2/5" : i % 3 === 1 ? "w-1/3" : "w-1/2"} /><Line className="h-3 w-1/5" /></div>
          <Skeleton className="hidden h-5 w-16 rounded-full sm:block" />
          <Line className="hidden w-24 md:block" />
        </div>
      ))}
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <Busy>
      <div className="grid gap-2"><Line className="w-32" /><Skeleton className="h-6 w-56" /></div>
      <Strip />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="grid gap-3 rounded-xl bg-card p-4 shadow-[var(--shadow-hairline)] lg:col-span-2">
          <Skeleton className="h-5 w-40" />
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="flex items-center gap-3"><Skeleton className="size-4 rounded-full" /><Line className="flex-1" /><Line className="w-16" /></div>)}
        </div>
        <div className="grid gap-3 rounded-xl bg-card p-4 shadow-[var(--shadow-hairline)]">
          <Skeleton className="h-5 w-36" />
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="grid gap-1.5"><Line className="w-4/5" /><Line className="h-3 w-1/2" /></div>)}
        </div>
      </div>
    </Busy>
  );
}

export function ListSkeleton({ toolbar = true, avatar = true }: { toolbar?: boolean; avatar?: boolean }) {
  return (
    <Busy>
      <Header />
      {toolbar ? <div className="flex flex-wrap gap-2"><Skeleton className="h-9 w-72 max-w-full" /><Skeleton className="h-9 w-36" /><Skeleton className="h-9 w-36" /></div> : null}
      <Rows avatar={avatar} />
    </Busy>
  );
}

export function BoardSkeleton() {
  return (
    <Busy className="max-w-none">
      <Header />
      <div className="flex gap-3 overflow-hidden">
        {Array.from({ length: 5 }, (_, c) => (
          <div key={c} className="grid w-64 shrink-0 content-start gap-2 rounded-xl border bg-muted/30 p-2">
            <Line className="m-1 w-24" />
            {Array.from({ length: 3 - (c % 2) }, (_, i) => <div key={i} className="grid gap-2 rounded-lg bg-card p-3 shadow-[var(--shadow-hairline)]"><Line className="w-3/4" /><Line className="h-3 w-1/2" /><Line className="h-3 w-1/3" /></div>)}
          </div>
        ))}
      </div>
    </Busy>
  );
}

export function CalendarSkeleton() {
  return (
    <Busy className="max-w-none">
      <div className="flex items-center justify-between"><Skeleton className="h-7 w-60" /><Skeleton className="h-8 w-72 max-w-[40vw]" /></div>
      <div className="overflow-hidden rounded-xl border">
        <div className="grid grid-cols-7 border-b bg-muted/40">{Array.from({ length: 7 }, (_, i) => <div key={i} className="p-2"><Line className="mx-auto w-8" /></div>)}</div>
        <div className="grid grid-cols-7">
          {Array.from({ length: 35 }, (_, i) => (
            <div key={i} className="grid min-h-24 content-start gap-1 border-r border-b p-1.5 [&:nth-child(7n)]:border-r-0">
              <Skeleton className="size-5 rounded-full" />
              {i % 4 === 1 ? <Line className="h-3 w-4/5" /> : null}
              {i % 6 === 2 ? <Line className="h-3 w-3/5" /> : null}
            </div>
          ))}
        </div>
      </div>
    </Busy>
  );
}

export function DetailSkeleton() {
  return (
    <Busy>
      <Line className="w-20" />
      <div className="flex items-center gap-3"><Skeleton className="size-11 rounded-xl" /><div className="grid gap-2"><Skeleton className="h-6 w-64 max-w-[60vw]" /><Line className="w-48" /></div></div>
      <Strip n={4} />
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <div className="grid content-start gap-3">
          <Skeleton className="h-9 w-80 max-w-full" />
          <Skeleton className="h-24 w-full rounded-xl" />
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="flex gap-3"><Skeleton className="size-7 rounded-full" /><div className="grid flex-1 gap-1.5"><Line className="w-3/4" /><Line className="h-3 w-1/4" /></div></div>)}
        </div>
        <div className="grid content-start gap-3">
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="grid gap-2 rounded-xl bg-card p-4 shadow-[var(--shadow-hairline)]"><Line className="w-28" /><Line className="w-full" /><Line className="w-2/3" /></div>)}
        </div>
      </div>
    </Busy>
  );
}

export function CardsSkeleton() {
  return (
    <Busy>
      <Header />
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 6 }, (_, i) => <div key={i} className="grid gap-2 rounded-xl bg-card p-4 shadow-[var(--shadow-hairline)]"><Skeleton className="h-4 w-3/5" /><Line className="w-full" /><Line className="w-4/5" /><Line className="h-3 w-1/3" /></div>)}
      </div>
    </Busy>
  );
}

export function FormSkeleton() {
  return (
    <div role="status" aria-busy="true" className="grid content-start gap-4">
      <span className="sr-only">Загрузка…</span>
      {Array.from({ length: 2 }, (_, c) => (
        <div key={c} className="grid gap-4 rounded-xl bg-card p-5 shadow-[var(--shadow-hairline)]">
          <div className="grid gap-2"><Skeleton className="h-5 w-48" /><Line className="w-72 max-w-full" /></div>
          {Array.from({ length: 3 }, (_, i) => <div key={i} className="grid gap-1.5"><Line className="w-24" /><Skeleton className="h-9 w-full" /></div>)}
        </div>
      ))}
    </div>
  );
}
