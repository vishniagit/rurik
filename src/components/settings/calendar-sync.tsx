"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CalendarSync, Loader2, RefreshCw, Unplug } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { TimeAgo } from "@/components/app/time-ago";
import { chooseCaldavCalendar, connectCaldav, disconnectCaldav, syncCaldavNow } from "@/server/calendar/caldav-actions";

const PRESETS = [
  { id: "yandex", label: "Яндекс Календарь", url: "https://caldav.yandex.ru/", hint: "Логин — адрес Яндекс Почты. Пароль приложения: id.yandex.ru → Безопасность → Пароли приложений → «Календарь CalDAV»." },
  { id: "custom", label: "Другой (Nextcloud, iCloud…)", url: "", hint: "Адрес CalDAV-сервера и пароль приложения. iCloud: https://caldav.icloud.com/ и пароль приложения Apple ID." },
] as const;

type Sync = { serverUrl: string; username: string; calendarName: string | null; enabled: boolean; lastSyncAt: string | null; lastError: string | null; lastStats: string | null } | null;

export function CalendarSyncCard({ sync }: { sync: Sync }) {
  const router = useRouter();
  const [preset, setPreset] = useState<(typeof PRESETS)[number]["id"]>(sync && !sync.serverUrl.includes("yandex") ? "custom" : "yandex");
  const [server, setServer] = useState(sync?.serverUrl ?? PRESETS[0].url);
  const [calendars, setCalendars] = useState<{ url: string; name: string }[] | null>(null);
  const [pending, start] = useTransition();
  const p = PRESETS.find((x) => x.id === preset)!;

  if (sync?.enabled && !calendars) {
    return (
      <div className="grid gap-3 text-sm" data-testid="caldav-connected">
        <p>Связано с <b>{sync.calendarName ?? "календарём"}</b> ({sync.username}). События синхронизируются в обе стороны каждые 10 минут.</p>
        {sync.lastError ? <p className="text-destructive">Ошибка: {sync.lastError}</p> : sync.lastSyncAt ? <p className="text-muted-foreground">Последняя синхронизация <TimeAgo date={sync.lastSyncAt} />{sync.lastStats ? ` · ${sync.lastStats}` : ""}</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button size="sm" disabled={pending} onClick={() => start(async () => { const r = await syncCaldavNow(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); })}>
            {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}Синхронизировать сейчас
          </Button>
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => { const r = await disconnectCaldav(); toast.success(r.message ?? ""); router.refresh(); })}><Unplug />Отключить</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div role="radiogroup" aria-label="Календарь" className="flex flex-wrap gap-2">
        {PRESETS.map((x) => (
          <Button key={x.id} type="button" size="sm" role="radio" aria-checked={preset === x.id} variant={preset === x.id ? "default" : "outline"}
            onClick={() => { setPreset(x.id); setServer(x.url); setCalendars(null); }}>{x.label}</Button>
        ))}
      </div>
      <form className="grid gap-3" onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => {
          const r = await connectCaldav({ serverUrl: server, username: String(fd.get("username") ?? ""), password: String(fd.get("password") ?? "") || undefined });
          if (!r.ok || !r.data) return void toast.error(r.error ?? "");
          setCalendars(r.data.calendars);
        });
      }}>
        <FieldGroup className="grid gap-3 sm:grid-cols-2">
          {preset === "custom" ? (
            <Field className="sm:col-span-2"><FieldLabel htmlFor="cd-url">Адрес сервера</FieldLabel><Input id="cd-url" value={server} onChange={(e) => setServer(e.target.value)} placeholder="https://cloud.example.ru/remote.php/dav/" /></Field>
          ) : null}
          <Field><FieldLabel htmlFor="cd-user">Логин</FieldLabel><Input id="cd-user" name="username" defaultValue={sync?.username ?? ""} autoComplete="off" /></Field>
          <Field><FieldLabel htmlFor="cd-pass">Пароль приложения</FieldLabel><Input id="cd-pass" name="password" type="password" autoComplete="new-password" placeholder={sync ? "сохранён — не менять" : ""} /></Field>
        </FieldGroup>
        <FieldDescription>{p.hint} Google Календарь по CalDAV без входа через Google не работает — для него используйте подписку по ссылке выше (в одну сторону).</FieldDescription>
        <Button type="submit" size="sm" className="w-fit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <CalendarSync />}Подключить</Button>
      </form>
      {calendars ? (
        <div className="grid gap-2">
          <p className="text-sm font-medium">Какой календарь связать с Рюриком?</p>
          {calendars.map((c) => (
            <Button key={c.url} variant="outline" className="justify-start" disabled={pending}
              onClick={() => start(async () => { const r = await chooseCaldavCalendar(c.url, c.name); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); setCalendars(null); router.refresh(); })}>
              {c.name}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
