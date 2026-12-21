import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { LoginTheme } from "./login-tools";
import "./login.css";
import { getCurrentUser } from "@/lib/auth/session";
import { telegramLoginBot } from "@/server/telegram/login";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Вход" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { next } = await searchParams;
  const nextPath = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/dashboard";

  return (
    <main className="ry-login">
      <header className="ry-login-top">
        <div className="ry-login-wordmark"><span aria-hidden="true"><LogoMark /></span>Рюрик</div>
        <LoginTheme />
      </header>

      <section className="ry-login-panel" aria-labelledby="login-title">
        <h1 id="login-title">Вход в Рюрик</h1>
        <p className="ry-login-subtitle">{nextPath === "/m" || nextPath.startsWith("/m/") ? "Кабинет руководителя" : "Юридическое сопровождение и безопасность"}</p>
        <LoginForm next={nextPath} telegram={!!(await telegramLoginBot())} />
      </section>
    </main>
  );
}
