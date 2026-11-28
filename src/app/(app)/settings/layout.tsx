import { PageHeader } from "@/components/app/page-header";
import { requireUser } from "@/lib/auth/session";
import { SettingsTabs } from "./settings-tabs";

export default async function SettingsLayout({ children }: LayoutProps<"/settings">) {
  const user = await requireUser();
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader title="Настройки" description="Профиль, команда, подключения и система" />
      <div className="grid gap-6 lg:grid-cols-[12rem_1fr]">
        <SettingsTabs isAdmin={user.role === "admin"} />
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}
