"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { MessagesSquare } from "lucide-react";
import { formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";

type Chat = {
  id: string; name: string; tgUsername: string | null; lastText: string | null; lastMessageAt: string; unread: number; status: string;
  clientId: string | null; clientName: string | null; assigneeName: string | null; blocked: boolean;
};
const BOXES = [["open", "Открытые"], ["mine", "Мои"], ["closed", "Закрытые"], ["all", "Все"]] as const;

export function ChatsShell({ chats, box, selectedId, configured, botUsername, isAdmin, children }: {
  chats: Chat[]; box: string; selectedId: string | null; configured: boolean; botUsername: string | null; isAdmin: boolean; children: React.ReactNode;
}) {
  const pathname = usePathname();
  return (
    <div className="-mx-4 -mt-5 flex flex-1 sm:-mx-6 lg:-mx-8 lg:-mb-10 lg:h-[calc(100dvh-3.5rem)]">
      <section aria-label="Чаты с клиентами" className={cn("flex w-full shrink-0 flex-col border-r lg:w-[22rem]", selectedId && "hidden lg:flex")}>
        <div className="grid gap-2 border-b p-3">
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight">Чаты</h1>
            {botUsername ? <a href={`https://t.me/${botUsername}`} target="_blank" rel="noreferrer" className="ml-auto text-xs text-primary hover:underline">@{botUsername}</a> : null}
          </div>
          {!configured ? (
            <p className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs">
              Бот для клиентов не подключён.{isAdmin ? <> <Link href="/settings/integrations" className="font-medium underline">Настройки → Ключи и домен</Link></> : " Попросите администратора."}
            </p>
          ) : null}
          <div className="flex gap-1 overflow-x-auto [scrollbar-width:none]">
            {BOXES.map(([v, l]) => (
              <Link key={v} href={v === "open" ? "/chats" : `/chats?box=${v}`} aria-current={box === v ? "page" : undefined}
                className={cn("shrink-0 rounded-md px-2 py-1 text-xs", box === v ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>{l}</Link>
            ))}
          </div>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {chats.length === 0 ? <li className="p-8 text-center text-sm text-muted-foreground">Чатов нет</li> : chats.map((c) => (
            <li key={c.id}>
              <Link href={`/chats/${c.id}${box !== "open" ? `?box=${box}` : ""}`} aria-current={selectedId === c.id ? "page" : undefined} data-testid={`chat-${c.name}`}
                className={cn("grid gap-0.5 border-b px-3 py-2.5 hover:bg-muted/50", selectedId === c.id && "bg-accent/60")}>
                <div className="flex items-center gap-2">
                  {c.unread ? <span className="min-w-5 rounded-full bg-primary px-1.5 text-center text-[11px] text-primary-foreground tabular" aria-label={`Новых: ${c.unread}`}>{c.unread}</span> : null}
                  <span className={cn("min-w-0 flex-1 truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.clientName ?? c.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{formatDue(c.lastMessageAt, true).label}</span>
                </div>
                <div className="truncate text-sm text-muted-foreground">{c.lastText ?? "—"}</div>
                <div className="flex gap-2 text-[11px] text-muted-foreground">
                  {c.clientName ? <span className="truncate">{c.name}</span> : <span>клиент не определён</span>}
                  {c.assigneeName ? <span className="truncate">→ {c.assigneeName}</span> : null}
                  {c.blocked ? <span className="text-destructive">остановил бота</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Переписка" className={cn("min-w-0 flex-1 overflow-y-auto", !selectedId && "hidden lg:block")} key={pathname}>{children}</section>
    </div>
  );
}

export function NoChat() {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted-foreground">
      <MessagesSquare className="size-8" aria-hidden />
      Клиенты пишут боту компании в Telegram — переписка появляется здесь. Выберите чат слева.
    </div>
  );
}
