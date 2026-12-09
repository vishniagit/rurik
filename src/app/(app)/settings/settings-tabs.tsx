"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

const GROUPS: { title: string; admin?: boolean; items: { href: string; label: string }[] }[] = [
  { title: "Личное", items: [{ href: "/settings", label: "Профиль" }, { href: "/settings/security", label: "Безопасность" }] },
  { title: "Команда", admin: true, items: [{ href: "/settings/users", label: "Пользователи" }, { href: "/settings/leader", label: "Приложение руководителя" }] },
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
  const router = useRouter();
  const groups = GROUPS.filter((g) => !g.admin || isAdmin);
  const current = groups.flatMap((g) => g.items).find((t) => t.href === pathname)?.href ?? "";
  return (
    <>
    {/* Phone: one grouped list instead of a long sideways strip of 20+ sections. */}
    <label className="grid gap-1 lg:hidden">
      <span className="text-xs font-medium text-muted-foreground">Раздел настроек</span>
      <select value={current} onChange={(e) => e.target.value && router.push(e.target.value)}
        className="h-11 w-full rounded-lg border bg-card px-3 text-sm font-medium shadow-[var(--shadow-hairline)] outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {current ? null : <option value="">Выберите раздел</option>}
        {groups.map((g) => (
          <optgroup key={g.title} label={g.title}>
            {g.items.map((t) => <option key={t.href} value={t.href}>{t.label}</option>)}
          </optgroup>
        ))}
      </select>
    </label>
    <nav aria-label="Разделы настроек" className="hidden lg:grid lg:content-start lg:gap-4">
      {groups.map((g) => (
        <div key={g.title} className="grid gap-0.5">
          <div className="px-2.5 text-xs font-medium text-muted-foreground">{g.title}</div>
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
    </>
  );
}
