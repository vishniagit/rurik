"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { saveCalendarSettings } from "@/server/calendar/actions";

export function CalendarSettingsForm({ settings }: { settings: { defaultRemindMinutes: number; dayStartHour: number; dayEndHour: number; defaultDurationMin: number } }) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const num = (name: keyof typeof settings, label: string, min: number, max: number) => (
    <Field>
      <FieldLabel htmlFor={name}>{label}</FieldLabel>
      <Input id={name} name={name} type="number" min={min} max={max} defaultValue={settings[name]} className="max-w-32" aria-invalid={!!errors[name]} />
      {errors[name] ? <FieldError>{errors[name]}</FieldError> : null}
    </Field>
  );
  return (
    <Card>
      <form onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(async () => { const r = await saveCalendarSettings(fd); setErrors(r.fieldErrors ?? {}); if (r.ok) toast.success(r.message ?? ""); });
      }}>
        <CardHeader>
          <CardTitle>Календарь</CardTitle>
          <CardDescription>Значения по умолчанию для новых событий и вид рабочего дня</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            {num("defaultRemindMinutes", "Напоминать за, минут", 0, 10080)}
            {num("defaultDurationMin", "Длительность встречи, минут", 5, 600)}
            {num("dayStartHour", "Рабочий день с, час", 0, 12)}
            {num("dayEndHour", "Рабочий день до, час", 13, 24)}
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
        </CardFooter>
      </form>
    </Card>
  );
}
