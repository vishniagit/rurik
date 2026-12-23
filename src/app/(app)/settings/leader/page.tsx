import type { Metadata } from "next";
import { LEADER_FOCUS } from "@/app/m/mode";
import Link from "next/link";
import QRCode from "qrcode";
import { eq } from "drizzle-orm";
import { CircleCheck, CircleDashed, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { telegramAccount } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { siteAddresses } from "@/server/network/addresses";
import { whisperStatus } from "@/server/telegram/transcribe";

export const metadata: Metadata = { title: "Приложение руководителя" };

type Check = { ok: boolean; title: string; text: string; fix?: { href: string; label: string } };

/** Where the leader app lives, what it needs for each way of opening it, and how to put it on the phone. */
export default async function LeaderAppPage() {
  const me = await requireRole("admin");
  const tg = await getSetting("telegram");
  const [linked] = await db.select({ username: telegramAccount.username }).from(telegramAccount).where(eq(telegramAccount.userId, me.id));
  const appUrl = (process.env.APP_URL ?? "").replace(/\/$/, "");
  const https = appUrl.startsWith("https://");
  const whisper = whisperStatus(tg.value.whisperModel, tg.value.whisperDevice);
  const bot = !!tg.secret.token && !!tg.value.botUsername;

  const addresses = [
    ...(https ? [{ url: `${appUrl}/m`, where: "по домену (HTTPS)" }] : []),
    ...siteAddresses().map((a) => ({ url: `${a.url}/m`, where: a.kind === "vpn" ? "по VPN" : `в офисной сети · ${a.device}` })),
  ].filter((a, i, all) => all.findIndex((b) => b.url === a.url) === i);
  const qrs = await Promise.all(addresses.map((a) => QRCode.toDataURL(a.url, { margin: 1, width: 200 })));

  const checks: Check[] = [
    { ok: true, title: "Приложение на машине", text: "Работает вместе с Рюриком на тех же данных: задачи, встречи и клиенты общие, ничего не копируется." },
    {
      ok: whisper.binary && whisper.model, title: "Распознавание голоса",
      text: whisper.binary && whisper.model ? `Локально на машине (модель ${tg.value.whisperModel}), запись никуда не уходит.` : "Не найден whisper на машине — кнопка «Надиктовать» ответит ошибкой.",
      fix: whisper.binary && whisper.model ? undefined : { href: "/settings/telegram", label: "Настройки Telegram и голоса" },
    },
    {
      ok: https, title: "HTTPS-адрес (домен)",
      text: https ? `Рюрик открывается по ${appUrl}: запись голоса прямо в приложении и кнопка в Telegram доступны.` : "Пока Рюрик открывается по http: голос записывается через диктофон телефона, а кнопка в Telegram недоступна — Telegram открывает приложения только по HTTPS.",
      fix: https ? undefined : { href: "/settings/integrations", label: "Подключить домен" },
    },
    { ok: bot, title: "Бот Telegram", text: bot ? `@${tg.value.botUsername} на связи.` : "Токен бота не указан.", fix: bot ? undefined : { href: "/settings/integrations", label: "Указать токен бота" } },
    { ok: tg.value.webLogin, title: "Вход через Telegram", text: tg.value.webLogin ? "Включён: приложение в Telegram входит само, без пароля (двухфакторная защита сохраняется)." : "Выключен — приложение в Telegram попросит пароль.", fix: tg.value.webLogin ? undefined : { href: "/settings/telegram", label: "Включить" } },
    { ok: !!linked, title: "Ваш Telegram подключён", text: linked ? `Подключён${linked.username ? ` как @${linked.username}` : ""}.` : "Ваш Telegram ещё не подключён к Рюрику.", fix: linked ? undefined : { href: "/settings", label: "Подключить в профиле" } },
    {
      ok: https && bot && !!linked && tg.value.webLogin, title: "Кнопка «Рюрик» в чате с ботом",
      text: https && bot && linked ? "Слева от поля сообщения в чате с ботом — открывает приложение прямо в Telegram. Команда /app — то же самое." : "Появится сама, когда будут домен, бот и ваш подключённый Telegram. До этого команда /app в боте присылает ссылку.",
    },
  ];

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Приложение руководителя</CardTitle>
          <CardDescription>
            {LEADER_FOCUS ? "«Мой день» и «Задачи». В чате можно составить план на день, а в задачах — записать личное дело или поручение. " :
              "Сегодня, задачи, календарь и клиенты. Добавление голосом, поручения с напоминаниями, карточки встреч и клиентов. "}
            Открывают только администраторы.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild><Link href="/m"><ExternalLink />Открыть приложение</Link></Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Адреса для телефона</CardTitle>
          <CardDescription>Наведите камеру телефона на код. Телефон должен быть в офисной сети или с включённым VPN.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-4 sm:grid-cols-2" data-testid="leader-addresses">
            {!addresses.length ? <li className="text-sm text-muted-foreground">Не удалось определить адрес для телефона. Откройте <Link href="/m" className="underline">/m</Link> на вашем сервере в VPN.</li> : null}
            {addresses.map((a, i) => (
              <li key={a.url} className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qrs[i]} alt={`QR-код: ${a.url}`} width={104} height={104} className="shrink-0 rounded-md bg-white p-1" />
                <div className="grid gap-1 text-sm">
                  <code className="break-all font-mono">{a.url}</code>
                  <span className="text-xs text-muted-foreground">{a.where}</span>
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Что готово</CardTitle>
          <CardDescription>Приложение уже работает в браузере телефона. Остальное включается по мере подключения.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-3" data-testid="leader-checks">
            {checks.map((c) => (
              <li key={c.title} className="flex gap-3 text-sm" data-ok={c.ok ? "" : undefined}>
                {c.ok ? <CircleCheck className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-label="Готово" /> : <CircleDashed className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label="Не готово" />}
                <div className="grid gap-0.5">
                  <b className="font-medium">{c.title}</b>
                  <span className="text-muted-foreground">{c.text}</span>
                  {c.fix ? <Link href={c.fix.href} className="w-fit text-primary underline-offset-4 hover:underline">{c.fix.label}</Link> : null}
                </div>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Как поставить на телефон</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div>
            <b className="font-medium">Android (Chrome)</b>
            <p className="text-muted-foreground">Откройте адрес выше → меню ⋮ → «Добавить на главный экран». Появится значок «Руководитель», приложение откроется сразу на «Сегодня».</p>
          </div>
          <div>
            <b className="font-medium">iPhone (Safari)</b>
            <p className="text-muted-foreground">Откройте адрес → кнопка «Поделиться» → «На экран „Домой“».</p>
          </div>
          <div>
            <b className="font-medium">Telegram</b>
            <p className="text-muted-foreground">В чате с ботом — кнопка «Рюрик» слева от поля ввода или команда /app. Вход происходит сам по вашему подключённому Telegram.</p>
          </div>
          <div>
            <b className="font-medium">Голос</b>
            <p className="text-muted-foreground">
              Рядом с полями — кнопка с микрофоном. {https ? "Запись идёт прямо в приложении: нажмите, говорите, нажмите ещё раз." : "Пока у Рюрика нет HTTPS, браузер не даёт микрофон странице: кнопка открывает диктофон телефона, после записи текст появится в поле."} Распознаёт машина в офисе, запись не уходит в интернет.
            </p>
          </div>
          <div>
            <b className="font-medium">На компьютере</b>
            <p className="text-muted-foreground">Тот же адрес открывается как сайт: разделы слева, всё остальное — как на телефоне. Полная версия Рюрика — по ссылке внизу слева.</p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
