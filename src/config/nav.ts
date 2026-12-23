import type { ComponentType } from "react";
import {
  IconAssistant, IconCalendar, IconChats, IconClients, IconConsultations, IconDashboard, IconDeals, IconDocuments, IconFinance, IconInbox,
  IconKnowledge, IconMail, IconReports, IconSettings, IconTasks,
} from "@/components/icons/ryurik-icons";

export type NavIcon = ComponentType<{ className?: string; strokeWidth?: number }>;
export type NavGroup = "work" | "clients" | "money" | "knowledge";
export const NAV_GROUPS: { id: NavGroup; title: string }[] = [
  { id: "work", title: "Работа" }, { id: "clients", title: "Клиенты" }, { id: "money", title: "Деньги" }, { id: "knowledge", title: "Знания" },
];

export type NavItem = {
  title: string;
  href: string;
  icon: NavIcon;
  group?: NavGroup;
  description: string;
  /** Shown in the phone bottom bar (max 4; the rest go to «Ещё»). */
  mobile?: boolean;
  keywords?: string[];
};

export const NAV_MAIN: NavItem[] = [
  { title: "Сводка", href: "/dashboard", icon: IconDashboard, group: "work", description: "Главное на сегодня", keywords: ["главная", "дашборд", "обзор"] },
  { title: "Мой день", href: "/day", icon: IconAssistant, group: "work", description: "Обсудить план, создать и завершить задачи голосом или в чате", keywords: ["голос", "план", "чат", "итоги"] },
  { title: "Входящие", href: "/inbox", icon: IconInbox, group: "work", mobile: true, description: "Новые письма, сообщения из Telegram и файлы, которые нужно разобрать", keywords: ["разбор", "новое"] },
  { title: "Контрагенты", href: "/clients", icon: IconClients, group: "clients", mobile: true, description: "Внутренние и внешние контрагенты, холодные лиды", keywords: ["crm", "клиенты", "контакты", "карточка", "лиды"] },
  { title: "Консультации", href: "/consultations", icon: IconConsultations, group: "clients", description: "Запись клиентов, итоги встреч, абонементы", keywords: ["приём", "встреча", "абонемент", "часы", "запись"] },
  { title: "Сделки", href: "/deals", icon: IconDeals, group: "clients", description: "Воронка продаж и статусы работы с клиентами", keywords: ["воронка", "продажи"] },
  { title: "Финансы", href: "/billing", icon: IconFinance, group: "money", description: "Счета, КП, акты, договоры, оплаты и долги клиентов", keywords: ["счета", "оплаты", "акты", "кп", "договор", "долги", "дебиторка", "товары", "услуги"] },
  { title: "Задачи", href: "/tasks", icon: IconTasks, group: "work", mobile: true, description: "Мои задачи и задачи команды со сроками", keywords: ["дела", "todo"] },
  { title: "Почта", href: "/mail", icon: IconMail, group: "clients", description: "Подключённые почтовые ящики и переписка с клиентами", keywords: ["email", "письма"] },
  { title: "Чаты", href: "/chats", icon: IconChats, group: "clients", description: "Переписка с клиентами в Telegram через бота компании", keywords: ["telegram", "мессенджер", "клиенты"] },
  { title: "Документы", href: "/documents", icon: IconDocuments, group: "knowledge", description: "Договоры, счета, сканы и любые файлы", keywords: ["файлы", "договоры"] },
  { title: "База знаний", href: "/knowledge", icon: IconKnowledge, group: "knowledge", description: "Ответы клиентам, памятки и порядок работы", keywords: ["статьи", "инструкции", "памятки", "faq", "wiki"] },
  { title: "Отчёты", href: "/reports", icon: IconReports, group: "money", description: "Продажи, работа команды и источники обращений", keywords: ["аналитика", "статистика", "выручка"] },
  { title: "Календарь", href: "/calendar", icon: IconCalendar, group: "work", mobile: true, description: "Встречи, звонки и напоминания", keywords: ["события", "встречи"] },
  { title: "Помощник", href: "/assistant", icon: IconAssistant, group: "knowledge", description: "Вопросы к базе на обычном языке: клиенты, сделки, счета, документы", keywords: ["ai", "claude", "спросить", "чат"] },
];

export const NAV_SETTINGS: NavItem = {
  title: "Настройки", href: "/settings", icon: IconSettings, description: "Профиль, пользователи и подключения", keywords: ["профиль", "пользователи"],
};

export const ALL_NAV: NavItem[] = [...NAV_MAIN, NAV_SETTINGS];

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}
