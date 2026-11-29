"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { authClient } from "@/lib/auth/client";
import { loginErrorMessage } from "@/lib/auth/messages";
import { TelegramStep } from "./telegram-step";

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
