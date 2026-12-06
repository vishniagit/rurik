import type { Metadata } from "next";
import { Mail } from "lucide-react";
import { mailListData } from "../data";
import { MailShell } from "../mail-shell";

export const metadata: Metadata = { title: "Почта" };

export default async function MailPage({ searchParams }: PageProps<"/mail">) {
  const d = await mailListData(await searchParams);
  return (
    <MailShell {...d} selectedId={null}>
      <div className="hidden h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted-foreground lg:flex">
        <Mail className="size-10 opacity-40" />
        {d.accounts.length ? "Выберите переписку слева" : "Подключите ящик в Настройки → Почта"}
      </div>
    </MailShell>
  );
}
