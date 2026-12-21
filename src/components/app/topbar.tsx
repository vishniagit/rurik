"use client";

import { usePathname } from "next/navigation";
import Link from "next/link";
import { SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { LogoMark } from "@/components/brand/logo";
import { findNavItem } from "@/config/nav";
import type { CurrentUser } from "@/lib/auth/session";
import { CommandMenu } from "./command-menu";
import { NotificationBell } from "./notification-bell";
import { UserMenu } from "./user-menu";

export function Topbar({ user, hidden = [] }: { user: CurrentUser; hidden?: string[] }) {
  const pathname = usePathname();
  const current = findNavItem(pathname);
  const { open } = useSidebar();

  return (
    <header className="sticky top-0 z-30 flex min-h-14 shrink-0 items-center gap-2 border-b bg-card/90 px-3 pt-safe backdrop-blur-xl sm:px-4 lg:min-h-16 lg:gap-3 lg:px-6">
      <SidebarTrigger className="hidden size-9 text-muted-foreground lg:inline-flex" aria-label={open ? "Свернуть меню" : "Развернуть меню"} aria-expanded={open} />
      <Link href="/dashboard" aria-label="Рюрик — сводка" className="grid size-9 shrink-0 place-items-center rounded-lg lg:hidden">
        <LogoMark className="size-8" />
      </Link>
      <span className="hidden min-w-0 truncate border-l pl-4 text-sm font-semibold tracking-tight lg:block">{current?.title ?? "Рюрик"}</span>
      <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
        <CommandMenu hidden={hidden} />
        <NotificationBell />
        <div className="lg:hidden">
          <UserMenu user={user} variant="topbar" />
        </div>
      </div>
    </header>
  );
}
