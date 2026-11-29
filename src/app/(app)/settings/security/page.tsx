import type { Metadata } from "next";
import { headers } from "next/headers";
import { desc, eq, gt, and } from "drizzle-orm";
import { db } from "@/db";
import { session, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PolicySwitch, SessionsList, TwoFactorCard } from "./security-forms";

export const metadata: Metadata = { title: "Безопасность" };

function describeAgent(ua: string | null) {
  if (!ua) return "Неизвестное устройство";
  const browser = /Edg\//.test(ua) ? "Edge" : /YaBrowser/.test(ua) ? "Яндекс Браузер" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Браузер";
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return [browser, os].filter(Boolean).join(" · ");
}

export default async function SecurityPage({ searchParams }: PageProps<"/settings/security">) {
  const me = await requireUser();
  const sp = await searchParams;
  const [s, [u], sessions, policy] = await Promise.all([
    auth.api.getSession({ headers: await headers() }),
    db.select({ enabled: user.twoFactorEnabled }).from(user).where(eq(user.id, me.id)),
    db.select().from(session).where(and(eq(session.userId, me.id), gt(session.expiresAt, new Date()))).orderBy(desc(session.updatedAt)),
    getSetting("security"),
  ]);
  const required = policy.value.require2fa && !u?.enabled;
  return (
    <div className="grid gap-4">
      {required || sp.required ? (
        <div role="alert" className="rounded-xl border border-warning/40 bg-warning/10 p-4 text-sm">
          Администратор включил обязательный двухфакторный вход. Включите его ниже, чтобы продолжить работу.
        </div>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Двухфакторный вход</CardTitle>
          <CardDescription>Кроме пароля — одноразовый код из приложения на телефоне (Яндекс Ключ, Google Authenticator, 1Password…)</CardDescription>
        </CardHeader>
        <CardContent>
          <TwoFactorCard enabled={!!u?.enabled} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Устройства</CardTitle>
          <CardDescription>Где выполнен вход в вашу учётную запись. Страницы, сохранённые для офлайна на отключённом устройстве, удаляются, как только оно выйдет в сеть; по истечении 7 дней они не показываются.</CardDescription>
        </CardHeader>
        <CardContent>
          <SessionsList
            sessions={sessions.map((x) => ({
              id: x.id, label: describeAgent(x.userAgent), ip: x.ipAddress, lastSeen: x.updatedAt.toISOString(), current: x.id === s?.session.id,
            }))}
          />
        </CardContent>
      </Card>
      {me.role === "admin" ? (
        <Card>
          <CardHeader>
            <CardTitle>Правило для команды</CardTitle>
            <CardDescription>Только для администраторов</CardDescription>
          </CardHeader>
          <CardContent>
            <PolicySwitch required={policy.value.require2fa} ownClientsOnly={policy.value.ownClientsOnly} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
