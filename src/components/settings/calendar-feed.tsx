"use client";

import { useState, useTransition } from "react";
import { Copy, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { calendarFeedUrl } from "@/server/calendar/actions";

export function CalendarFeed() {
  const [url, setUrl] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = (regen = false) => start(async () => { const r = await calendarFeedUrl(regen); if (r.url) setUrl(r.url); });
  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Подпишитесь на свой календарь Рюрика в календаре телефона или компьютера (iPhone: Настройки → Календарь → Учётные записи → Другое → Подписной календарь). Работает при включённом VPN.
      </p>
      {url ? (
        <div className="flex gap-2">
          <Input readOnly value={url} aria-label="Ссылка на календарь" className="font-mono text-xs" onFocus={(e) => e.target.select()} />
          <Button variant="outline" size="icon" aria-label="Скопировать ссылку" onClick={async () => { await navigator.clipboard.writeText(url).catch(() => undefined); toast.success("Ссылка скопирована"); }}><Copy /></Button>
          <Button variant="ghost" size="icon" aria-label="Выпустить новую ссылку" onClick={() => confirm("Старая ссылка перестанет работать. Продолжить?") && load(true)}><RefreshCw /></Button>
        </div>
      ) : (
        <Button variant="outline" className="w-fit" disabled={pending} onClick={() => load()}>Показать ссылку для подписки</Button>
      )}
    </div>
  );
}
