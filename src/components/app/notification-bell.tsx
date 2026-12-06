"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CheckCheck } from "lucide-react";
import { IconBell } from "@/components/icons/ryurik-icons";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TimeAgo } from "@/components/app/time-ago";
import { cn } from "@/lib/utils";
import { listNotifications, readNotifications, unreadNotifications, type NotificationRow } from "@/server/notifications";

/** The bell in the top bar: everything Рюрик told you, newest first. */
export function NotificationBell() {
  const router = useRouter();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<NotificationRow[] | null>(null);

  const refresh = useCallback(() => {
    // A failure here is often a page older than the running build: let VersionWatch check and offer a reload.
    if (document.visibilityState === "visible") unreadNotifications().then(setCount).catch(() => window.dispatchEvent(new Event("ryurik:check-version")));
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refresh]);

  const onOpen = (o: boolean) => {
    setOpen(o);
    if (o) listNotifications().then(setRows).catch(() => setRows([]));
  };
  const go = (n: NotificationRow) => {
    setOpen(false);
    if (!n.read) {
      setCount((c) => Math.max(0, c - 1));
      void readNotifications([n.id]);
    }
    if (n.url) router.push(n.url);
  };

  return (
    <Popover open={open} onOpenChange={onOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" className="relative shrink-0" aria-label={count ? `Уведомления: ${count} новых` : "Уведомления"}>
          <IconBell />
          {count ? <span className="absolute top-1 right-1 min-w-4 rounded-full bg-primary px-1 text-center text-[10px] leading-4 text-primary-foreground tabular" aria-hidden>{count > 99 ? "99+" : count}</span> : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-1.5rem))] p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <h2 className="text-sm font-semibold">Уведомления</h2>
          <Button variant="ghost" size="sm" disabled={!count} onClick={() => { void readNotifications(); setCount(0); setRows((r) => r?.map((x) => ({ ...x, read: true })) ?? r); }}>
            <CheckCheck />Прочитать все
          </Button>
        </div>
        <ul className="max-h-[60vh] overflow-y-auto">
          {rows === null ? <li className="p-6 text-center text-sm text-muted-foreground">Загрузка…</li> : rows.length === 0 ? (
            <li className="p-6 text-center text-sm text-muted-foreground">Пока тихо. Здесь появятся напоминания, поручения, сообщения клиентов и оплаты.</li>
          ) : rows.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => go(n)} className={cn("grid w-full gap-0.5 border-b px-3 py-2.5 text-left hover:bg-muted/60", !n.read && "bg-accent/40")} data-testid="notification">
                <span className={cn("text-sm", !n.read && "font-medium")}>{n.title}</span>
                {n.body ? <span className="line-clamp-2 text-xs whitespace-pre-line text-muted-foreground">{n.body}</span> : null}
                <span className="text-[11px] text-muted-foreground"><TimeAgo date={n.createdAt} /></span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
