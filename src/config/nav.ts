import {
  LayoutDashboard, ChartColumn, Inbox, Users, Handshake, ListChecks, Mail, FolderOpen, CalendarDays, Settings, Wallet, MessageCircleQuestion, MessagesSquare, CalendarClock, BookOpen,
  type LucideIcon,
} from "lucide-react";

export type NavItem = {
  title: string;
  href: string;
  icon: LucideIcon;
  description: string;
  /** Shown in the phone bottom bar (max 4; the rest go to «Ещё»). */
  mobile?: boolean;
  keywords?: string[];
};

export const NAV_MAIN: NavItem[] = [
  { title: "Сводка", href: "/dashboard", icon: LayoutDashboard, description: "Главное на сегодня", keywords: ["главная", "дашборд", "обзор"] },
  { title: "Входящие", href: "/inbox", icon: Inbox, mobile: true, description: "Новые письма, сообщения из Telegram и файлы, которые нужно разобрать", keywords: ["разбор", "новое"] },
  { title: "Клиенты", href: "/clients", icon: Users, mobile: true, description: "Компании и люди, с которыми работает команда", keywords: ["crm", "контакты", "карточка"] },
  { title: "Консультации", href: "/consultations", icon: CalendarClock, description: "Запись клиентов, итоги встреч, абонементы", keywords: ["приём", "встреча", "абонемент", "часы", "запись"] },
  { title: "Сделки", href: "/deals", icon: Handshake, description: "Воронка продаж и статусы работы с клиентами", keywords: ["воронка", "продажи"] },
  { title: "Финансы", href: "/billing", icon: Wallet, description: "Счета, КП, акты, договоры, оплаты и долги клиентов", keywords: ["счета", "оплаты", "акты", "кп", "договор", "долги", "дебиторка", "товары", "услуги"] },
  { title: "Задачи", href: "/tasks", icon: ListChecks, mobile: true, description: "Мои задачи и задачи команды со сроками", keywords: ["дела", "todo"] },
  { title: "Почта", href: "/mail", icon: Mail, description: "Подключённые почтовые ящики и переписка с клиентами", keywords: ["email", "письма"] },
  { title: "Чаты", href: "/chats", icon: MessagesSquare, description: "Переписка с клиентами в Telegram через бота компании", keywords: ["telegram", "мессенджер", "клиенты"] },
  { title: "Документы", href: "/documents", icon: FolderOpen, description: "Договоры, счета, сканы и любые файлы", keywords: ["файлы", "договоры"] },
  { title: "База знаний", href: "/knowledge", icon: BookOpen, description: "Ответы клиентам, памятки и порядок работы", keywords: ["статьи", "инструкции", "памятки", "faq", "wiki"] },
  { title: "Отчёты", href: "/reports", icon: ChartColumn, description: "Продажи, работа команды и источники обращений", keywords: ["аналитика", "статистика", "выручка"] },
  { title: "Календарь", href: "/calendar", icon: CalendarDays, mobile: true, description: "Встречи, звонки и напоминания", keywords: ["события", "встречи"] },
  { title: "Помощник", href: "/assistant", icon: MessageCircleQuestion, description: "Вопросы к базе на обычном языке: клиенты, сделки, счета, документы", keywords: ["ai", "claude", "спросить", "чат"] },
];

export const NAV_SETTINGS: NavItem = {
  title: "Настройки", href: "/settings", icon: Settings, description: "Профиль, пользователи и подключения", keywords: ["профиль", "пользователи"],
};

export const ALL_NAV: NavItem[] = [...NAV_MAIN, NAV_SETTINGS];

export function findNavItem(pathname: string): NavItem | undefined {
  return ALL_NAV.find((i) => pathname === i.href || pathname.startsWith(`${i.href}/`));
}
