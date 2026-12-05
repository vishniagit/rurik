import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo, LogoMark } from "@/components/brand/logo";
import { IconClients, IconFinance, IconTasks } from "@/components/icons/ryurik-icons";
import { getCurrentUser } from "@/lib/auth/session";
import { telegramLoginBot } from "@/server/telegram/login";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next } = await searchParams;
  const nextPath = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  return (
    <main className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden overflow-hidden bg-[#1b2f63] p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(40rem_30rem_at_0%_0%,rgb(255_255_255/0.09),transparent),radial-gradient(30rem_24rem_at_100%_100%,rgb(224_170_62/0.16),transparent)]" />
        <div className="relative flex items-center gap-3">
          <LogoMark className="size-10 [&_rect]:fill-white/10" />
          <span className="text-xl font-semibold tracking-tight">Рюрик</span>
        </div>
        <div className="relative max-w-md">
          <p className="text-3xl leading-tight font-semibold tracking-tight">Дела клиентов — в одном месте</p>
          <ul className="mt-8 grid gap-4 text-sm text-white/80">
            <li className="flex gap-3"><IconClients className="size-5 shrink-0 text-[#e0aa3e]" />Карточка клиента: договоры, консультации, переписка и файлы</li>
            <li className="flex gap-3"><IconTasks className="size-5 shrink-0 text-[#e0aa3e]" />Задачи и сроки команды, напоминания в Telegram</li>
            <li className="flex gap-3"><IconFinance className="size-5 shrink-0 text-[#e0aa3e]" />Счета, акты и оплаты без отдельной таблицы</li>
          </ul>
        </div>
        <p className="relative text-xs text-white/50">Внутренняя система компании. Доступ выдаёт администратор.</p>
      </aside>
      <div className="flex items-center justify-center p-4 sm:p-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex justify-center lg:hidden">
            <Logo size="lg" />
          </div>
          <div className="rounded-xl border bg-card p-6 shadow-[var(--shadow-hairline)] sm:p-8">
            <h1 className="text-lg font-semibold tracking-tight">Вход в Рюрик</h1>
            <p className="mt-1 mb-6 text-sm text-muted-foreground">Учётную запись или приглашение в Telegram выдаёт администратор.</p>
            <LoginForm next={nextPath} telegram={!!(await telegramLoginBot())} />
          </div>
        </div>
      </div>
    </main>
  );
}
