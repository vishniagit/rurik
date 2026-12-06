"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronRight, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { IconSettings } from "@/components/icons/ryurik-icons";
import { setLaunchChecklistHidden } from "@/server/onboarding-actions";
import type { LaunchItem } from "@/server/onboarding";

/** «Запуск системы»: what is left to set up before the team works for real. Admins only; ticks itself off. */
export function LaunchChecklist({ items }: { items: LaunchItem[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(true);
  const [all, setAll] = useState(false);
  const done = items.filter((i) => i.done).length;
  const left = items.filter((i) => !i.done);
  return (
    <Card data-testid="launch-checklist">
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base"><IconSettings className="size-5 text-primary" />Запуск системы</CardTitle>
          <CardDescription>Готово {done} из {items.length}. Каждый пункт отмечается сам, когда сделан.</CardDescription>
          <div className="mt-2 h-1.5 w-full max-w-sm overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" onClick={() => setOpen((v) => !v)}>{open ? "Свернуть" : "Показать"}</Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => { await setLaunchChecklistHidden(true); router.refresh(); })}>Скрыть</Button>
        </div>
      </CardHeader>
      {open ? (
        <CardContent className="grid grid-cols-1 gap-1">
          {left.map((i, n) => (
            <div key={i.id} className={`flex min-w-0 items-start gap-3 rounded-md px-2 py-2 hover:bg-muted/50${n >= 3 && !all ? " max-sm:hidden" : ""}`}>
              <span className="mt-0.5 size-5 shrink-0 rounded-full border border-border" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{i.title}</div>
                <div className="text-xs text-muted-foreground">{i.hint}</div>
                {i.command ? (
                  <div className="mt-1.5 flex min-w-0 items-center gap-1">
                    <code className="min-w-0 flex-1 truncate rounded bg-muted px-2 py-1 font-mono text-[11px]" title={i.command}>{i.command}</code>
                    <Button variant="ghost" size="icon-sm" aria-label="Скопировать команду" onClick={() => void navigator.clipboard?.writeText(i.command!).then(() => toast.success("Команда скопирована"))}><Copy /></Button>
                  </div>
                ) : null}
              </div>
              {i.href ? (
                <Link href={i.href} className="inline-flex shrink-0 items-center gap-0.5 text-sm text-primary hover:underline">Настроить<ChevronRight className="size-4" /></Link>
              ) : null}
            </div>
          ))}
          {left.length > 3 && !all ? (
            <Button variant="ghost" size="sm" className="w-fit sm:hidden" onClick={() => setAll(true)}>Ещё {left.length - 3}</Button>
          ) : null}
          {done ? (
            <div className={`flex min-w-0 items-start gap-3 px-2 py-2 text-sm text-muted-foreground${!all ? " max-sm:hidden" : ""}`}>
              <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-success text-white"><Check className="size-3.5" /></span>
              <span className="min-w-0">Сделано: {items.filter((i) => i.done).map((i) => i.title).join(" · ")}</span>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
