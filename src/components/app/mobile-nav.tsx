"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { IconMore } from "@/components/icons/ryurik-icons";
import { ALL_NAV, NAV_MAIN } from "@/config/nav";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const PRIMARY = NAV_MAIN.filter((i) => i.mobile);

export function MobileNav({ counts, hidden = [] }: { counts: Record<string, number>; hidden?: string[] }) {
  const MORE = ALL_NAV.filter((i) => !i.mobile && !hidden.includes(i.href));
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => pathname === href || pathname.startsWith(`${href}/`);
  const moreActive = MORE.some((i) => active(i.href));

  const tab = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl py-1.5 text-[11px] font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <>
      <nav
        aria-label="Основные разделы"
        className="ry-workspace-tabs fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 pb-safe backdrop-blur-xl lg:hidden"
      >
        <div className="mx-auto flex h-16 max-w-lg items-stretch gap-1 px-2">
          {PRIMARY.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active(item.href) ? "page" : undefined}
              className={cn(tab, active(item.href) ? "text-primary" : "text-muted-foreground hover:text-foreground")}
            >
              <span className="relative">
                <item.icon className="size-5" strokeWidth={active(item.href) ? 2.3 : 1.8} />
                {counts[item.href] ? <span className="absolute -top-1.5 -right-2.5 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground tabular">{counts[item.href] > 99 ? "99+" : counts[item.href]}</span> : null}
              </span>
              <span className="truncate">{item.title}</span>
            </Link>
          ))}
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={open}
            data-current={moreActive}
            className={cn(tab, moreActive ? "text-primary" : "text-muted-foreground hover:text-foreground")}
          >
            <IconMore className="size-5" />
            <span>Ещё</span>
          </button>
        </div>
      </nav>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="max-h-[90dvh] overflow-y-auto rounded-t-2xl pb-safe">
          <SheetHeader>
            <SheetTitle>Ещё разделы</SheetTitle>
            <SheetDescription className="sr-only">Остальные разделы приложения</SheetDescription>
          </SheetHeader>
          <div className="grid grid-cols-2 gap-2 px-4 pb-6">
            {MORE.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active(item.href) ? "page" : undefined}
                className={cn(
                  "flex min-w-0 items-center gap-2 rounded-xl border px-2 py-3 text-[0.8125rem] font-medium transition-colors hover:bg-muted sm:gap-3 sm:px-3 sm:text-sm",
                  active(item.href) && "border-primary/40 bg-accent text-accent-foreground",
                )}
              >
                <item.icon className="size-5 shrink-0" />
                <span className="[overflow-wrap:anywhere]">{item.title}</span>
              </Link>
            ))}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}
