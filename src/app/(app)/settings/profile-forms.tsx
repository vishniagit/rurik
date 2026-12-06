"use client";

import { useActionState, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check } from "lucide-react";
import { ACCENTS, applyAppearance, DENSITIES, RADII, type Appearance } from "@/lib/appearance";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { changeOwnPassword, updateProfileName, type ActionResult } from "./actions";

function useResultToast(state: ActionResult | null, onOk?: () => void) {
  const onOkRef = useRef(onOk);
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      if (state.message) toast.success(state.message);
      onOkRef.current?.();
    } else if (state.error) toast.error(state.error);
  }, [state]);
}

export function NameForm({ defaultName }: { defaultName: string }) {
  const [state, action, pending] = useActionState(updateProfileName, null);
  useResultToast(state);
  const err = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form action={action} className="flex flex-col gap-3 sm:flex-row sm:items-end">
      <Field className="flex-1">
        <FieldLabel htmlFor="name">Имя</FieldLabel>
        <Input id="name" name="name" defaultValue={defaultName} autoComplete="name" aria-invalid={!!err?.name} />
        {err?.name ? <FieldError>{err.name}</FieldError> : null}
      </Field>
      <Button type="submit" disabled={pending}>Сохранить</Button>
    </form>
  );
}

export function PasswordForm() {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useActionState(changeOwnPassword, null);
  useResultToast(state, () => formRef.current?.reset());
  const err = state && !state.ok ? state.fieldErrors : undefined;
  return (
    <form ref={formRef} action={action}>
      <FieldGroup className="max-w-sm">
        <Field>
          <FieldLabel htmlFor="currentPassword">Текущий пароль</FieldLabel>
          <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" aria-invalid={!!err?.currentPassword} />
          {err?.currentPassword ? <FieldError>{err.currentPassword}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="newPassword">Новый пароль</FieldLabel>
          <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" aria-invalid={!!err?.newPassword} />
          {err?.newPassword ? <FieldError>{err.newPassword}</FieldError> : null}
        </Field>
        <Field>
          <FieldLabel htmlFor="confirm">Повторите пароль</FieldLabel>
          <Input id="confirm" name="confirm" type="password" autoComplete="new-password" aria-invalid={!!err?.confirm} />
          {err?.confirm ? <FieldError>{err.confirm}</FieldError> : null}
        </Field>
        <div>
          <Button type="submit" disabled={pending}>Сменить пароль</Button>
        </div>
      </FieldGroup>
    </form>
  );
}

const THEMES = [
  { value: "light", label: "Светлая", icon: Sun },
  { value: "dark", label: "Тёмная", icon: Moon },
  { value: "system", label: "Как в системе", icon: Monitor },
] as const;

const noop = () => () => {};
/** False during SSR and hydration, true afterwards: the chosen theme is known only in the browser. */
const useHydrated = () => useSyncExternalStore(noop, () => true, () => false);

export function ThemePicker() {
  const { theme: chosen, setTheme } = useTheme();
  const theme = useHydrated() ? chosen : undefined;
  return (
    <div role="radiogroup" aria-label="Тема" className="grid grid-cols-3 gap-2 sm:max-w-md">
      {THEMES.map((t) => (
        <button
          key={t.value}
          type="button"
          role="radio"
          aria-checked={theme === t.value}
          onClick={() => setTheme(t.value)}
          className={cn(
            "flex flex-col items-center gap-2 rounded-xl border p-3 text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
            theme === t.value && "border-primary bg-accent text-accent-foreground",
          )}
        >
          <t.icon className="size-5" />
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function AppearancePicker({ initial }: { initial: Appearance }) {
  const [look, setLook] = useState(initial);
  const update = (patch: Partial<Appearance>) => {
    const next = { ...look, ...patch };
    setLook(next);
    applyAppearance(next);
  };
  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <span className="text-sm font-medium">Цветовая схема</span>
        <div role="radiogroup" aria-label="Цветовая схема" className="flex flex-wrap gap-2">
          {ACCENTS.map((a) => (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={look.accent === a.id}
              onClick={() => update({ accent: a.id })}
              className={cn(
                "flex items-center gap-2 rounded-xl border py-1.5 pr-3 pl-1.5 text-sm transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
                look.accent === a.id && "border-primary bg-accent text-accent-foreground",
              )}
            >
              <span className="flex size-6 items-center justify-center rounded-lg" style={{ background: a.swatch }}>
                {look.accent === a.id ? <Check className="size-3.5 text-white mix-blend-difference" /> : null}
              </span>
              {a.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <Segmented label="Скругления" value={look.radius} options={RADII} onChange={(v) => update({ radius: v })} />
        <Segmented label="Плотность" value={look.density} options={DENSITIES} onChange={(v) => update({ density: v })} />
      </div>
    </div>
  );
}

function Segmented<T extends string>({ label, value, options, onChange }: {
  label: string; value: T; options: readonly { id: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <div className="grid gap-2">
      <span className="text-sm font-medium">{label}</span>
      <div role="radiogroup" aria-label={label} className="inline-flex w-fit rounded-xl border bg-muted/40 p-1">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={value === o.id}
            onClick={() => onChange(o.id)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring",
              value === o.id ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}
