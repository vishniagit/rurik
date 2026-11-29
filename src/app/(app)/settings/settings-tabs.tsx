"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const GROUPS: { title: string; admin?: boolean; items: { href: string; label: string }[] }[] = [
  { title: "Личное", items: [{ href: "/settings", label: "Профиль" }, { href: "/settings/security", label: "Безопасность" }] },
  { title: "Команда", admin: true, items: [{ href: "/settings/users", label: "Пользователи" }] },
  {
    title: "Подключения", admin: true,
    items: [
      { href: "/settings/integrations", label: "Ключи и домен" }, { href: "/settings/ai", label: "AI" },
      { href: "/settings/mail", label: "Почта" }, { href: "/settings/mail-rules", label: "Метки и правила" }, { href: "/settings/telegram", label: "Telegram" },
    ],
  },
  {
    title: "Работа", admin: true,
    items: [
      { href: "/settings/crm", label: "CRM и консультации" }, { href: "/settings/company", label: "Реквизиты и документы" }, { href: "/settings/automations", label: "Автоматизации" },
      { href: "/settings/pipeline", label: "Воронка" }, { href: "/settings/calendar", label: "Календарь" }, { href: "/settings/templates", label: "Шаблоны писем" },
      { href: "/settings/documents", label: "Хранилище и документы" }, { href: "/settings/import", label: "Импорт и экспорт" },
    ],
  },
  {
    title: "Система", admin: true,
    items: [
      { href: "/settings/network", label: "Сеть и доступ" }, { href: "/settings/backups", label: "Резервные копии" }, { href: "/settings/alerts", label: "Оповещения" },
      { href: "/settings/audit", label: "Журнал действий" }, { href: "/settings/system", label: "Состояние" },
    ],
  },
];

export function SettingsTabs({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();
  const groups = GROUPS.filter((g) => !g.admin || isAdmin);
  return (
    <nav aria-label="Разделы настроек" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] lg:mx-0 lg:grid lg:content-start lg:gap-4 lg:overflow-visible lg:px-0">
      {groups.map((g) => (
        <div key={g.title} className="contents lg:grid lg:gap-0.5">
          <div className="hidden px-2.5 text-xs font-medium text-muted-foreground lg:block">{g.title}</div>
          {g.items.map((t) => {
            const active = pathname === t.href;
            return (
              <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
                className={cn("shrink-0 rounded-lg px-2.5 py-1.5 text-sm whitespace-nowrap transition-colors", active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                {t.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
