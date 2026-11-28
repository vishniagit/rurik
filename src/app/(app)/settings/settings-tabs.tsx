"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export function SettingsTabs({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/settings", label: "Профиль" },
    ...(isAdmin
      ? [
          { href: "/settings/users", label: "Пользователи" },
          { href: "/settings/integrations", label: "Подключения" },
          { href: "/settings/ai", label: "AI" },
          { href: "/settings/mail", label: "Почта" },
          { href: "/settings/telegram", label: "Telegram" },
          { href: "/settings/pipeline", label: "Воронка" },
          { href: "/settings/calendar", label: "Календарь" },
          { href: "/settings/documents", label: "Документы" },
        ]
      : []),
  ];
  return (
    <nav aria-label="Разделы настроек" className="-mb-2 flex gap-1 overflow-x-auto border-b [scrollbar-width:none]">
      {tabs.map((t) => {
        const active = pathname === t.href;
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors",
              active ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
