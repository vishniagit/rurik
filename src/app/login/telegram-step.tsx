"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FieldError, FieldGroup } from "@/components/ui/field";

type Started = { url: string; code: number; qr: string; expiresIn: number };

async function call<T>(path: string, method: "GET" | "POST"): Promise<{ ok: boolean; status: number; data: T & { message?: string; twoFactorRedirect?: boolean } }> {
  const res = await fetch(`/api/auth${path}`, { method, headers: method === "POST" ? { "Content-Type": "application/json" } : undefined, body: method === "POST" ? "{}" : undefined, cache: "no-store" });
  return { ok: res.ok, status: res.status, data: await res.json().catch(() => ({})) };
}

/** Shows the number to confirm in the bot and waits for the answer. */
export function TelegramStep({ onDone, onTwoFactor, onBack }: { onDone: () => void; onTwoFactor: () => void; onBack: () => void }) {
  const [started, setStarted] = useState<Started | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const finish = useCallback(async () => {
    const r = await call<{ ok?: boolean }>("/sign-in/username", "POST");
    if (r.ok && r.data.twoFactorRedirect) return onTwoFactor();
    if (r.ok) return onDone();
    setError(r.status === 429 ? "Слишком много попыток. Подождите минуту." : r.data.message ?? "Не удалось войти");
  }, [onDone, onTwoFactor]);

  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const r = await call<{ status?: string }>("/telegram-login/status", "GET").catch(() => null);
      if (stop) return;
      if (r?.data.status === "approved") return void finish();
      if (r?.data.status === "denied") return setError("Вход отклонён в Telegram.");
      if (r?.data.status === "expired") return setError("Время вышло. Получите новое число.");
      if (r?.status === 429) return setError("Слишком много попыток. Подождите минуту.");
      timer = setTimeout(poll, 2000);
    };
    // A tick later, so that a re-mount does not create two requests.
    timer = setTimeout(async () => {
      const r = await call<Started>("/telegram-login/start", "POST").catch(() => null);
      if (stop) return;
      if (!r?.ok) return setError(r?.status === 429 ? "Слишком много попыток. Подождите минуту." : r?.data.message ?? "Не удалось начать вход");
      setStarted(r.data);
      timer = setTimeout(poll, 2000);
    }, 0);
    return () => { stop = true; clearTimeout(timer); };
  }, [attempt, finish]);

  return (
    <FieldGroup>
      <div className="flex items-center gap-2 text-sm font-medium"><Send className="size-5 text-primary" />Вход через Telegram</div>
      {error ? (
        <>
          <FieldError role="alert">{error}</FieldError>
          <Button type="button" onClick={() => { setError(null); setStarted(null); setAttempt((n) => n + 1); }}>Получить новое число</Button>
        </>
      ) : started ? (
        <div className="grid justify-items-center gap-3 text-center">
          <p className="text-sm text-muted-foreground">Откройте бота и нажмите там это число:</p>
          <div className="font-mono text-5xl font-semibold tracking-widest" data-testid="tg-code">{started.code}</div>
          <Button asChild size="lg" className="w-full"><a href={started.url} target="_blank" rel="noreferrer" data-testid="tg-link"><ExternalLink />Открыть Telegram</a></Button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={started.qr} alt="QR-код для входа с телефона" width={160} height={160} className="hidden rounded-lg bg-white p-1 sm:block" />
          <p className="flex items-center gap-2 text-xs text-muted-foreground" role="status"><Loader2 className="size-3.5 animate-spin" />Жду подтверждения</p>
        </div>
      ) : (
        <div className="flex justify-center py-6"><Loader2 className="size-6 animate-spin text-muted-foreground" aria-label="Загрузка" /></div>
      )}
      <button type="button" className="text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={onBack}>Войти по email и паролю</button>
    </FieldGroup>
  );
}
