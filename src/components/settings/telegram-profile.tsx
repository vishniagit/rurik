"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Bot, ExternalLink, Send, Unlink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { createTelegramLink, saveTelegramPrefs, sendTestTelegram, unlinkTelegram } from "@/server/telegram/actions";

type Prefs = { newEmail: boolean; inbox: boolean; assigned: boolean; taskReminders: boolean; eventReminders: boolean; digest: boolean; digestHour: number; money?: boolean; automations?: boolean };
const LABELS: [keyof Omit<Prefs, "digestHour">, string][] = [
  ["newEmail", "Новые письма"], ["assigned", "Мне поручили задачу"], ["taskReminders", "Напоминания о задачах со временем"],
  ["eventReminders", "Напоминания о встречах"], ["money", "Оплаты и просроченные счета"], ["automations", "Сообщения автоматизаций"],
  ["digest", "Утренняя сводка дел"],
];

export function TelegramProfile({ botUsername, linked, prefs }: { botUsername: string | null; linked: { username: string | null } | null; prefs: Prefs | null }) {
  const router = useRouter();
  const [p, setP] = useState(prefs);
  const [link, setLink] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const update = (patch: Partial<Prefs>) => {
    const next = { ...p!, ...patch };
    setP(next);
    start(async () => { const r = await saveTelegramPrefs(next); if (!r.ok) toast.error(r.error); });
  };
  if (!botUsername) return <p className="text-sm text-muted-foreground">Бот ещё не подключён — администратор добавляет его в Настройки → Подключения.</p>;
  if (!linked) {
    return (
      <div className="grid gap-3">
        <p className="text-sm text-muted-foreground">Получайте уведомления и отправляйте в Рюрик голосовые, фото и заметки о клиентах прямо из Telegram (@{botUsername}).</p>
        {link ? (
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild><a href={link} target="_blank" rel="noreferrer"><ExternalLink />Открыть @{botUsername}</a></Button>
            <span className="text-xs text-muted-foreground">Нажмите «Запустить» в Telegram. Ссылка действует 15 минут.</span>
            <Button variant="ghost" size="sm" onClick={() => router.refresh()}>Я подключился</Button>
          </div>
        ) : (
          <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => {
            e.preventDefault();
            const password = String(new FormData(e.currentTarget).get("password") ?? "");
            start(async () => { const r = await createTelegramLink(password); if (r.url) setLink(r.url); else toast.error(r.error); });
          }}>
            <div className="grid gap-1">
              <label htmlFor="tg-password" className="text-xs text-muted-foreground">Ваш пароль для подключения</label>
              <Input id="tg-password" name="password" type="password" autoComplete="current-password" required className="w-60" />
            </div>
            <Button type="submit" disabled={pending}><Bot />Подключить Telegram</Button>
          </form>
        )}
      </div>
    );
  }
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Bot className="size-4 text-success" />Подключён{linked.username ? ` как @${linked.username}` : ""}
        <Button variant="outline" size="sm" className="ml-auto" onClick={() => start(async () => { const r = await sendTestTelegram(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}><Send />Тест</Button>
        <Button variant="ghost" size="sm" onClick={() => confirm("Отключить Telegram?") && start(async () => { await unlinkTelegram(); router.refresh(); })}><Unlink />Отключить</Button>
      </div>
      {p ? (
        <div className="grid gap-3">
          {LABELS.map(([k, l]) => (
            <label key={k} className="flex items-center justify-between gap-3 text-sm">
              {l}
              <Switch checked={p[k] !== false} onCheckedChange={(v) => update({ [k]: v } as Partial<Prefs>)} aria-label={l} />
            </label>
          ))}
          <label className="flex items-center justify-between gap-3 text-sm">
            Время утренней сводки
            <Select value={String(p.digestHour)} onValueChange={(v) => update({ digestHour: Number(v) })} disabled={!p.digest}>
              <SelectTrigger size="sm" className="w-24" aria-label="Время утренней сводки"><SelectValue /></SelectTrigger>
              <SelectContent>{[6, 7, 8, 9, 10, 11].map((h) => <SelectItem key={h} value={String(h)}>{`${h}:00`}</SelectItem>)}</SelectContent>
            </Select>
          </label>
        </div>
      ) : null}
    </div>
  );
}
