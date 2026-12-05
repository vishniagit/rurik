"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { IconClients, IconKnowledge } from "@/components/icons/ryurik-icons";
import { addDemoData, addStarterContent, deleteDemoData } from "@/server/content/actions";

export function ContentCard({ demo }: { demo: { present: boolean; clients: number } }) {
  const [pending, start] = useTransition();
  const [busy, setBusy] = useState<"starter" | "demo" | "remove" | null>(null);
  const run = (what: typeof busy, fn: () => Promise<string>) => {
    setBusy(what);
    start(async () => {
      try { toast.success(await fn()); } catch (e) { toast.error(e instanceof Error ? e.message : "Не получилось"); } finally { setBusy(null); }
    });
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>Наполнение</CardTitle>
        <CardDescription>Готовые справочники и инструкции для консалтинга, а также пример клиентов, чтобы показать систему команде</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center">
          <IconKnowledge className="size-6 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Стартовые справочники и статьи</div>
            <div className="text-muted-foreground">Виды консультаций, услуги, теги клиентов, причины отказа и 10 статей базы знаний «Как работать в Рюрике». Добавляется только то, чего ещё нет; цены — 0 ₽, укажите свои.</div>
          </div>
          <Button variant="outline" disabled={pending} onClick={() => run("starter", async () => {
            const r = await addStarterContent();
            const n = r.types + r.services + r.dictionary + r.articles;
            return n ? `Добавлено: видов консультаций ${r.types}, услуг ${r.services}, значений справочников ${r.dictionary}, статей ${r.articles}` : "Всё уже есть — ничего не добавлено";
          })}>
            {busy === "starter" ? <Loader2 className="animate-spin" /> : null}Добавить
          </Button>
        </div>
        <div className="flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center" data-testid="demo-data">
          <IconClients className="size-6 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 text-sm">
            <div className="font-medium">Пример клиентов {demo.present ? <span className="ml-1 rounded bg-accent px-1.5 py-0.5 text-xs text-accent-foreground">добавлен: {demo.clients}</span> : null}</div>
            <div className="text-muted-foreground">Шесть вымышленных клиентов с тегом «Демо»: сделки, задачи, консультации, абонемент. Удаляются одной кнопкой вместе со всем, что к ним относится. Счета не создаются, нумерация документов не сдвигается.</div>
          </div>
          {demo.present ? (
            <Button variant="outline" disabled={pending} onClick={() => {
              if (!confirm("Удалить демо-клиентов и всё, что к ним относится (сделки, задачи, консультации, документы)?")) return;
              run("remove", async () => `Удалено демо-клиентов: ${(await deleteDemoData()).removed}`);
            }}>
              {busy === "remove" ? <Loader2 className="animate-spin" /> : null}Удалить пример
            </Button>
          ) : (
            <Button variant="outline" disabled={pending} onClick={() => run("demo", async () => {
              const r = await addDemoData();
              return r.already ? "Пример уже добавлен" : `Добавлено демо-клиентов: ${r.created}`;
            })}>
              {busy === "demo" ? <Loader2 className="animate-spin" /> : null}Добавить пример
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
