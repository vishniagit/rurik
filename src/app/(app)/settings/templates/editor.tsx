"use client";

import { useState, useTransition } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { saveTemplates } from "@/server/templates";

type T = { id: string; name: string; subject: string; body: string };

export function TemplatesEditor({ initial }: { initial: T[] }) {
  const [items, setItems] = useState(initial);
  const [pending, start] = useTransition();
  const set = (i: number, patch: Partial<T>) => setItems((x) => x.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <Card>
      <CardHeader>
        <CardTitle>Шаблоны писем</CardTitle>
        <CardDescription>Вставляются в новое письмо и ответ. Подстановки: {"{клиент}"}, {"{контакт}"}, {"{менеджер}"}.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {items.map((t, i) => (
          <div key={t.id} className="grid gap-2 rounded-xl border p-3">
            <div className="flex gap-2">
              <Input value={t.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Название шаблона" placeholder="Название" />
              <Button variant="ghost" size="icon" aria-label={`Удалить шаблон ${t.name}`} onClick={() => setItems((x) => x.filter((_, j) => j !== i))}><Trash2 /></Button>
            </div>
            <Input value={t.subject} onChange={(e) => set(i, { subject: e.target.value })} aria-label="Тема" placeholder="Тема письма" />
            <Textarea value={t.body} onChange={(e) => set(i, { body: e.target.value })} aria-label="Текст" rows={4} />
          </div>
        ))}
        <Button variant="outline" className="w-fit" onClick={() => setItems((x) => [...x, { id: Math.random().toString(36).slice(2, 10), name: "Новый шаблон", subject: "", body: "" }])}><Plus />Шаблон</Button>
      </CardContent>
      <CardFooter className="mt-5 border-t pt-5">
        <Button disabled={pending} onClick={() => start(async () => { const r = await saveTemplates(items); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>
          {pending ? <Loader2 className="animate-spin" /> : null}Сохранить
        </Button>
      </CardFooter>
    </Card>
  );
}
