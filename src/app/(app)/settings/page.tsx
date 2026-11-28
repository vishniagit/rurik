import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { NameForm, PasswordForm, ThemePicker } from "./profile-forms";

export const metadata: Metadata = { title: "Профиль" };

export default async function ProfilePage() {
  const user = await requireUser();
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
          <CardDescription>Тема интерфейса на этом устройстве</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemePicker />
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
          <CardTitle>Уведомления</CardTitle>
          <CardDescription>
            Push-уведомления на это устройство появятся на этапе 7 — для них нужен HTTPS-адрес приложения.
          </CardDescription>
        </CardHeader>
      </Card>
    </div>
  );
}
