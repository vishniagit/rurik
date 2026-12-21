"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NAV_GROUPS, NAV_MAIN, NAV_SETTINGS } from "@/config/nav";
import { Logo, LogoMark } from "@/components/brand/logo";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel, SidebarHeader,
  SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarRail, useSidebar,
} from "@/components/ui/sidebar";
import type { CurrentUser } from "@/lib/auth/session";
import { UserMenu } from "./user-menu";
import "./workspace.css";

export function AppSidebar({ user, counts, hidden = [] }: { user: CurrentUser; counts: Record<string, number>; hidden?: string[] }) {
  const pathname = usePathname();
  const { state } = useSidebar();
  const isActive = (href: string) => pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Sidebar collapsible="icon" aria-label="Основное меню" className="ry-workspace-sidebar">
      <SidebarHeader className="h-16 justify-center px-4 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-0">
        <Link href="/dashboard" aria-label="Рюрик — сводка" className="inline-flex w-fit rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {state === "collapsed" ? <LogoMark className="size-7" /> : <Logo />}
        </Link>
      </SidebarHeader>
      <SidebarContent className="gap-0">
        {NAV_GROUPS.map((g) => {
          const items = NAV_MAIN.filter((i) => i.group === g.id && !hidden.includes(i.href));
          if (!items.length) return null;
          return (
            <SidebarGroup key={g.id} className="py-1.5">
              <SidebarGroupLabel>{g.title}</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-0.5">
                  {items.map((item) => (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton asChild isActive={isActive(item.href)} tooltip={item.title}>
                        <Link href={item.href} aria-current={isActive(item.href) ? "page" : undefined}>
                          <item.icon />
                          <span>{item.title}</span>
                        </Link>
                      </SidebarMenuButton>
                      {counts[item.href] ? <SidebarMenuBadge aria-label={`${counts[item.href]} новых`}>{counts[item.href] > 99 ? "99+" : counts[item.href]}</SidebarMenuBadge> : null}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          );
        })}
      </SidebarContent>
      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild isActive={isActive(NAV_SETTINGS.href)} tooltip={NAV_SETTINGS.title}>
              <Link href={NAV_SETTINGS.href} aria-current={isActive(NAV_SETTINGS.href) ? "page" : undefined}>
                <NAV_SETTINGS.icon />
                <span>{NAV_SETTINGS.title}</span>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <UserMenu user={user} variant="sidebar" />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail aria-label="Переключить меню" title="Переключить меню" />
    </Sidebar>
  );
}
