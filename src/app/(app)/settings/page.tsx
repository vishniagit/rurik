import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { cookies } from "next/headers";
import { APPEARANCE_COOKIE, parseAppearance } from "@/lib/appearance";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { mailSignature, telegramAccount } from "@/db/schema";
import { MailSignatureForm } from "@/components/settings/mail-signature";
import { getSetting } from "@/lib/settings/store";
import { TelegramProfile } from "@/components/settings/telegram-profile";
import { CalendarFeed } from "@/components/settings/calendar-feed";
import { CalendarSyncCard } from "@/components/settings/calendar-sync";
import { calendarSync } from "@/db/schema";
import { PushToggle } from "@/components/settings/push-toggle";
import { AppearancePicker, NameForm, PasswordForm, ThemePicker } from "./profile-forms";

export const metadata: Metadata = { title: "Профиль" };

export default async function ProfilePage() {
  const user = await requireUser();
  const look = parseAppearance((await cookies()).get(APPEARANCE_COOKIE)?.value);
  const [tg, [acc], [cs], [sign]] = await Promise.all([
    getSetting("telegram"), db.select().from(telegramAccount).where(eq(telegramAccount.userId, user.id)), db.select().from(calendarSync).where(eq(calendarSync.userId, user.id)),
    db.select().from(mailSignature).where(eq(mailSignature.userId, user.id)),
  ]);
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Профиль</CardTitle>
          <CardDescription>
            {user.email} · {ROLE_LABELS[user.role]}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <NameForm defaultName={user.name} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Оформление</CardTitle>
          <CardDescription>Тема, цвет акцента, скругления и плотность — на этом устройстве</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <ThemePicker />
          <AppearancePicker initial={look} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Пароль</CardTitle>
          <CardDescription>После смены пароля другие устройства выйдут из аккаунта</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordForm />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Подпись в письмах</CardTitle>
          <CardDescription>Добавляется к письмам, которые отправляете вы. Если пусто — берётся подпись ящика.</CardDescription>
        </CardHeader>
        <CardContent>
          <MailSignatureForm initial={sign?.text ?? ""} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Уведомления на устройстве</CardTitle>
          <CardDescription>Push от Рюрика на этот телефон или компьютер — те же события, что и в Telegram</CardDescription>
        </CardHeader>
        <CardContent>
          <PushToggle />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Календарь на телефоне</CardTitle>
          <CardDescription>Ваши события Рюрика в обычном приложении «Календарь»</CardDescription>
        </CardHeader>
        <CardContent>
          <CalendarFeed />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Синхронизация с Яндекс Календарём и др.</CardTitle>
          <CardDescription>В обе стороны: ваши встречи из Рюрика появятся в календаре, а события оттуда — в Рюрике</CardDescription>
        </CardHeader>
        <CardContent>
          <CalendarSyncCard sync={cs ? { serverUrl: cs.serverUrl, username: cs.username, calendarName: cs.calendarName, enabled: cs.enabled && !!cs.calendarUrl, lastSyncAt: cs.lastSyncAt?.toISOString() ?? null, lastError: cs.lastError, lastStats: cs.lastStats } : null} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Telegram</CardTitle>
          <CardDescription>Уведомления и приём информации о клиентах через бота</CardDescription>
        </CardHeader>
        <CardContent>
          <TelegramProfile botUsername={tg.secret.token ? tg.value.botUsername ?? null : null} linked={acc ? { username: acc.username } : null} prefs={acc?.prefs ?? null} />
        </CardContent>
      </Card>
    </div>
  );
}
