"use client";

import { usePathname } from "next/navigation";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { LogoMark } from "@/components/brand/logo";
import { findNavItem } from "@/config/nav";
import type { CurrentUser } from "@/lib/auth/session";
import { CommandMenu } from "./command-menu";
import { NotificationBell } from "./notification-bell";
import { UserMenu } from "./user-menu";

export function Topbar({ user, hidden = [] }: { user: CurrentUser; hidden?: string[] }) {
  const pathname = usePathname();
  const current = findNavItem(pathname);

  return (
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b bg-background/85 px-3 pt-safe backdrop-blur-xl supports-[backdrop-filter]:bg-background/70 sm:px-4">
      <SidebarTrigger className="hidden lg:inline-flex" aria-label="Свернуть меню" />
      <LogoMark className="size-7 shrink-0 lg:hidden" />
      <span className="hidden min-w-0 truncate border-l pl-3 text-sm font-medium lg:block">{current?.title ?? "Рюрик"}</span>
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
