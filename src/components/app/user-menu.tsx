"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { ChevronsUpDown, LogOut, Monitor, Moon, Smartphone, Sun, UserRound } from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuSub,
  DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SidebarMenuButton } from "@/components/ui/sidebar";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import type { CurrentUser } from "@/lib/auth/session";
import { initials, UserAvatar } from "./user-avatar";

export function useSignOut() {
  const router = useRouter();
  return async () => {
    await authClient.signOut();
    // Offline copies of pages hold this user's data — drop them on sign-out.
    await globalThis.caches?.delete("ryurik-pages").catch(() => undefined);
    router.replace("/login");
    router.refresh();
  };
}

export function UserMenu({ user, variant }: { user: CurrentUser; variant: "sidebar" | "topbar" }) {
  const { theme, setTheme } = useTheme();
  const signOut = useSignOut();

  const trigger =
    variant === "sidebar" ? (
      <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent" title="Меню пользователя">
        <UserAvatar name={user.name} image={user.image} />
        <span className="grid flex-1 text-left text-sm leading-tight">
          <span className="truncate font-medium">{user.name}</span>
          <span className="truncate text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
        </span>
        <ChevronsUpDown className="ml-auto size-4 text-muted-foreground" />
      </SidebarMenuButton>
    ) : (
      <Button variant="ghost" size="icon" className="rounded-full" aria-label={`${initials(user.name)} — меню пользователя`}>
        <UserAvatar name={user.name} image={user.image} className="size-8 rounded-full" />
      </Button>
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-60" align="end" side={variant === "sidebar" ? "right" : "bottom"} sideOffset={8}>
        <DropdownMenuLabel className="font-normal">
          <div className="grid gap-0.5">
            <span className="truncate text-sm font-medium">{user.name}</span>
            <span className="truncate text-xs text-muted-foreground">{user.email}</span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem asChild>
            <Link href="/settings"><UserRound />Профиль</Link>
          </DropdownMenuItem>
          {user.role === "admin" ? (
            <DropdownMenuItem asChild>
              <Link href="/m"><Smartphone />Приложение руководителя</Link>
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuSub>
            <DropdownMenuSubTrigger><Sun className="dark:hidden" /><Moon className="hidden dark:block" />Тема</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                <DropdownMenuRadioItem value="light"><Sun />Светлая</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark"><Moon />Тёмная</DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system"><Monitor />Как в системе</DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={signOut}><LogOut />Выйти</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
