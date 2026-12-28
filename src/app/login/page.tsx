import {directorOnly} from "@/lib/portal.mjs";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogoMark } from "@/components/brand/logo";
import { LoginTheme } from "./login-tools";
import "./login.css";
import { getCurrentUser, mustEnroll2fa } from "@/lib/auth/session";
import { telegramLoginBot } from "@/server/telegram/login";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: directorOnly() ? "Вход в кабинет руководителя" : "Вход" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const separate=directorOnly();
  const user = await getCurrentUser();
  const needsEnrollment = separate && user && await mustEnroll2fa(user);
  if (user && !needsEnrollment) redirect(separate ? "/m" : "/dashboard");
  const { next } = await searchParams;
  const nextPath = separate ? (next === "/m/tasks" ? "/m/tasks" : "/m") : typeof next === "string" && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/dashboard";

  return (
    <main className="ry-login">
      <header className="ry-login-top">
        <div className="ry-login-wordmark"><span aria-hidden="true"><LogoMark /></span>Рюрик</div>
        <LoginTheme />
      </header>

      <section className="ry-login-panel" aria-labelledby="login-title">
        <h1 id="login-title">{separate?"Кабинет руководителя":"Вход в Рюрик"}</h1>
        <p className="ry-login-subtitle">{separate ? "Мой день, проекты и поручения" : nextPath === "/m" || nextPath.startsWith("/m/") ? "Кабинет руководителя" : "Юридическое сопровождение и безопасность"}</p>
        {needsEnrollment ? <p role="status">Войдите в основную CRM и включите двухфакторную авторизацию в разделе «Настройки → Безопасность». Затем обновите эту страницу.</p> :
          <LoginForm next={nextPath} telegram={!separate && !!(await telegramLoginBot())} />}
      </section>
    </main>
  );
}
