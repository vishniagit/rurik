"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import { loginErrorMessage } from "@/lib/auth/messages";
import { forgetTelegramLaunch, telegramLaunch } from "@/lib/telegram/webapp";
import { TelegramStep } from "./telegram-step";

const noSubscribe = () => () => {};

export function LoginForm({ next, telegram }: { next: string; telegram: boolean }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<"password" | "totp" | "backup" | "telegram">("password");
  const [pending, startTransition] = useTransition();

  const done = useCallback(() => {
    router.replace(next);
    router.refresh();
  }, [router, next]);
  const twoFactor = useCallback(() => setStep("totp"), []);
  const back = useCallback(() => { setError(null); setStep("password"); }, []);

  // Opened from the Telegram Mini App: sign in with its launch data (once — each launch string works one time).
  const hasLaunch = useSyncExternalStore(noSubscribe, () => !!telegramLaunch(), () => false);
  const [miniDone, setMiniDone] = useState(false);
  const tried = useRef(false);
  useEffect(() => {
    if (!hasLaunch || tried.current) return;
    tried.current = true;
    void (async () => {
      const res = await fetch("/api/auth/sign-in/username", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ initData: telegramLaunch()?.initData ?? "" }), cache: "no-store" }).catch(() => null);
      const data = (await res?.json().catch(() => ({}))) as { twoFactorRedirect?: boolean } | undefined;
      setMiniDone(true);
      if (res?.ok && data?.twoFactorRedirect) return twoFactor();
      if (res?.ok) return done();
      forgetTelegramLaunch();
      setError(res?.status === 429 ? "Слишком много попыток. Подождите минуту." : "Telegram не подтвердил вход. Закройте приложение и откройте его снова из бота — или войдите по паролю.");
    })();
  }, [hasLaunch, done, twoFactor]);
  const miniApp = hasLaunch && !miniDone;

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const { data, error } = await authClient.signIn.email({
        email: String(form.get("email") ?? "").trim(),
        password: String(form.get("password") ?? ""),
        rememberMe: true,
      });
      if (error) {
        setError(loginErrorMessage(error));
        return;
      }
      if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
        setStep("totp");
        return;
      }
      done();
    });
  }

  function onCode(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const code = String(form.get("code") ?? "").replace(/\s/g, "");
    const trustDevice = form.get("trust") === "on";
    setError(null);
    startTransition(async () => {
      const { error } = step === "totp"
        ? await authClient.twoFactor.verifyTotp({ code, trustDevice })
        : await authClient.twoFactor.verifyBackupCode({ code, trustDevice });
      if (error) {
        setError(error.status === 429 ? "Слишком много попыток. Подождите минуту." : step === "totp" ? "Неверный код. Проверьте время на телефоне и попробуйте ещё раз." : "Резервный код не подошёл");
        return;
      }
      done();
    });
  }

  if (miniApp) {
    return <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="size-4 animate-spin" />Входим через Telegram…</p>;
  }
    if (step === "telegram") return <TelegramStep onDone={done} onTwoFactor={twoFactor} onBack={back} />;

  if (step !== "password") {
    return (
      <form onSubmit={onCode} noValidate key={step}>
        <FieldGroup>
          <div className="flex items-center gap-2 text-sm font-medium"><ShieldCheck className="size-5 text-primary" />Двухфакторная проверка</div>
          <Field>
            <FieldLabel htmlFor="code">{step === "totp" ? "Код из приложения" : "Резервный код"}</FieldLabel>
            <Input
              id="code" name="code" required autoFocus autoComplete="one-time-code"
              inputMode={step === "totp" ? "numeric" : "text"} pattern={step === "totp" ? "[0-9 ]*" : undefined}
              maxLength={step === "totp" ? 7 : 24} className="font-mono tracking-widest"
            />
            <FieldDescription>
              {step === "totp" ? "6 цифр из Яндекс Ключа, Google Authenticator или другого приложения." : "Один из кодов, сохранённых при включении защиты. Каждый код — одноразовый."}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="trust" name="trust" />
            <FieldLabel htmlFor="trust" className="font-normal">Доверять этому устройству 30 дней</FieldLabel>
          </Field>
          {error ? <FieldError role="alert">{error}</FieldError> : null}
          <Button type="submit" size="lg" className="w-full" disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : null}
            Подтвердить
          </Button>
          <div className="flex justify-between text-sm">
            <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => { setError(null); setStep(step === "totp" ? "backup" : "totp"); }}>
              {step === "totp" ? "Нет телефона? Резервный код" : "Ввести код из приложения"}
            </button>
            <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => { setError(null); setStep("password"); }}>
              Назад
            </button>
          </div>
        </FieldGroup>
      </form>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" autoComplete="username" required autoFocus inputMode="email" />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">Пароль</FieldLabel>
          <Input id="password" name="password" type="password" autoComplete="current-password" required />
        </Field>
        {error ? <FieldError role="alert">{error}</FieldError> : null}
        <Button type="submit" size="lg" className="w-full" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : null}
          Войти
        </Button>
        {telegram ? (
          <Button type="button" size="lg" variant="outline" className="w-full" onClick={() => { setError(null); setStep("telegram"); }}>
            <Send />Войти через Telegram
          </Button>
        ) : null}
      </FieldGroup>
    </form>
  );
}
