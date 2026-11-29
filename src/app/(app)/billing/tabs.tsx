"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/billing", label: "Документы" }, { href: "/billing/payments", label: "Оплаты" },
  { href: "/billing/debts", label: "Должники" }, { href: "/billing/products", label: "Товары и услуги" },
];

export function BillingTabs() {
  const pathname = usePathname();
  if (/^\/billing\/[0-9a-f-]{36}/.test(pathname)) return null;
  return (
    <nav aria-label="Разделы финансов" className="-mx-1 flex gap-1 overflow-x-auto px-1 [scrollbar-width:none]">
      {TABS.map((t) => {
        const active = pathname === t.href;
        return (
          <Link key={t.href} href={t.href} aria-current={active ? "page" : undefined}
            className={cn("shrink-0 rounded-lg px-3 py-1.5 text-sm whitespace-nowrap transition-colors", active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
