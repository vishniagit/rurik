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
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <CardTitle className="flex items-center gap-2 text-base"><IconSettings className="size-5 text-primary" />Запуск системы</CardTitle>
          <CardDescription className="text-xs tabular">Готово {done} из {items.length}</CardDescription>
          <div className="h-1.5 w-28 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className="h-full rounded-full bg-primary" style={{ width: `${Math.round((done / items.length) * 100)}%` }} />
          </div>
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Свернуть" : "Показать"}</Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => start(async () => { await setLaunchChecklistHidden(true); router.refresh(); })}>Скрыть</Button>
        </div>
      </CardHeader>
      {open ? (
        <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {left.slice(0, all ? left.length : 3).map((i, n) => (
            <div key={i.id} className="grid min-w-0 grid-cols-[auto_1fr] items-start gap-x-2.5 gap-y-1 rounded-xl bg-muted/50 p-3">
              <span className="grid size-5 place-items-center rounded-full bg-card text-xs font-medium text-muted-foreground" aria-hidden>{n + 1}</span>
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
                <Link href={i.href} className="col-start-2 inline-flex min-h-8 w-fit items-center gap-0.5 self-end text-xs font-medium text-primary hover:underline">Настроить<ChevronRight className="size-4" /></Link>
              ) : null}
            </div>
          ))}
          {left.length > 3 ? (
            <Button variant="ghost" size="sm" className="col-span-full w-fit" aria-expanded={all} onClick={() => setAll((v) => !v)}>{all ? "Показать меньше" : `Ещё ${left.length - 3}`}</Button>
          ) : null}
          {done && (all || left.length <= 3) ? (
            <div className="col-span-full flex min-w-0 items-start gap-2 text-xs text-muted-foreground">
              <Check className="size-4 shrink-0 text-success" />
              <span className="min-w-0">{items.filter((i) => i.done).map((i) => i.title).join(" · ")}</span>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
