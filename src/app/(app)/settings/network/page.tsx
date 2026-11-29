import type { Metadata } from "next";
import { headers } from "next/headers";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { localName, siteAddresses } from "@/server/network/addresses";
import { AccessForm } from "./form";

export const metadata: Metadata = { title: "Сеть и доступ" };

export default async function NetworkPage() {
  await requireRole("admin");
  const net = await getSetting("network");
  const mine = (await headers()).get("x-forwarded-for") ?? "";
  const list = siteAddresses();
  const appUrl = process.env.APP_URL ?? "";
  const https = appUrl.startsWith("https://");
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Адреса Рюрика сейчас</CardTitle>
          <CardDescription>По ним сайт открывается с других компьютеров и телефонов. После переезда адрес в сети изменится — администраторам придёт уведомление.</CardDescription>
        </CardHeader>
        <CardContent>
          <ul className="grid gap-2 text-sm" data-testid="site-addresses">
            {list.map((a) => (
              <li key={a.device + a.ip} className="flex flex-wrap items-baseline gap-2">
                <code className="font-mono">{a.url}</code>
                <span className="text-xs text-muted-foreground">{a.kind === "vpn" ? "по VPN" : "в локальной сети"} · {a.device}</span>
              </li>
            ))}
            <li className="flex flex-wrap items-baseline gap-2">
              <code className="font-mono">{localName()}</code>
              <span className="text-xs text-muted-foreground">по имени — не меняется при переезде; на некоторых Android не открывается</span>
            </li>
          </ul>
          {https ? <p className="mt-3 text-sm text-muted-foreground">Включён домен с HTTPS: обращения по этим адресам переадресуются на {appUrl}.</p> : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Кто может открывать сайт</CardTitle>
          <CardDescription>Вы сейчас заходите с адреса <code className="font-mono">{mine || "неизвестен"}</code>. Вход по паролю или Telegram нужен в любом случае.</CardDescription>
        </CardHeader>
        <CardContent>
          <AccessForm initial={{ mode: net.value.mode, allow: net.value.allow.join("\n") }} />
        </CardContent>
      </Card>
    </div>
  );
}
