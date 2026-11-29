import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/brand/logo";
import { getCurrentUser } from "@/lib/auth/session";
import { telegramLoginBot } from "@/server/telegram/login";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next } = await searchParams;
  const nextPath = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";

  return (
    <main className="relative flex min-h-dvh items-center justify-center overflow-hidden p-4">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60rem_40rem_at_50%_-10%,color-mix(in_oklch,var(--primary)_14%,transparent),transparent)]"
      />
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center">
          <Logo className="[&_svg]:size-10 [&>span:last-child]:text-xl" />
        </div>
        <div className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
          <h1 className="text-lg font-semibold tracking-tight">Вход в Рюрик</h1>
          <p className="mt-1 mb-6 text-sm text-muted-foreground">Учётную запись или приглашение в Telegram выдаёт администратор.</p>
          <LoginForm next={nextPath} telegram={!!(await telegramLoginBot())} />
        </div>
      </div>
    </main>
  );
}
