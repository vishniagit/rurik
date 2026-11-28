import { PageHeader } from "@/components/app/page-header";
import { requireUser } from "@/lib/auth/session";
import { SettingsTabs } from "./settings-tabs";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const user = await requireUser();
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
      <PageHeader title="Настройки" description="Профиль, пользователи и подключения" />
      <SettingsTabs isAdmin={user.role === "admin"} />
      {children}
    </div>
  );
}
