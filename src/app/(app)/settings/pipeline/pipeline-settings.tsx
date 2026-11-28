"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { StageDot } from "@/components/crm/badges";
import { FormDialog } from "@/components/crm/form-dialog";
import { SelectField, TextField } from "@/components/crm/fields";
import { STAGE_COLORS, STAGE_KINDS, plural } from "@/lib/crm/constants";
import { addDictionaryItem, deleteStage, moveStage, removeDictionaryItem, saveStage } from "@/server/crm-actions";

type Stage = { id: string; name: string; color: string; kind: "open" | "won" | "lost"; deals: number };

export function PipelineSettings({ stages, sources }: { stages: Stage[]; sources: { id: string; value: string }[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Stage | "new" | null>(null);
  const [, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => { const r = await fn(); if (!r.ok) toast.error(r.error ?? "Ошибка"); else if (r.message) toast.success(r.message); router.refresh(); });
  const s = editing === "new" ? null : editing;

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Этапы воронки</CardTitle>
          <CardDescription>Колонки доски «Сделки». «Успех» и «Провал» закрывают сделку.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1">
          {stages.map((st, i) => (
            <div key={st.id} className="flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-muted/50">
              <StageDot color={st.color} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{st.name}</span>
              <span className="hidden text-xs text-muted-foreground sm:inline">{STAGE_KINDS[st.kind]}</span>
              <span className="w-20 text-right text-xs text-muted-foreground tabular">{st.deals} {plural(st.deals, "сделка", "сделки", "сделок")}</span>
              <Button variant="ghost" size="icon-xs" aria-label={`Выше: ${st.name}`} disabled={i === 0} onClick={() => run(() => moveStage(st.id, -1))}><ArrowUp /></Button>
              <Button variant="ghost" size="icon-xs" aria-label={`Ниже: ${st.name}`} disabled={i === stages.length - 1} onClick={() => run(() => moveStage(st.id, 1))}><ArrowDown /></Button>
              <Button variant="ghost" size="icon-xs" aria-label={`Изменить: ${st.name}`} onClick={() => setEditing(st)}><Pencil /></Button>
              <Button variant="ghost" size="icon-xs" aria-label={`Удалить: ${st.name}`} onClick={() => confirm(`Удалить этап «${st.name}»?`) && run(() => deleteStage(st.id))}><Trash2 /></Button>
            </div>
          ))}
          <Button variant="ghost" className="mt-1 w-fit" onClick={() => setEditing("new")}><Plus />Этап</Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Источники клиентов</CardTitle>
          <CardDescription>Откуда приходят клиенты — список в карточке клиента</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {sources.map((x) => (
              <span key={x.id} className="inline-flex items-center gap-1 rounded-full border py-1 pr-1 pl-3 text-sm">
                {x.value}
                <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Удалить источник ${x.value}`} onClick={() => run(() => removeDictionaryItem(x.id))}><X /></Button>
              </span>
            ))}
          </div>
          <form className="flex max-w-sm gap-2" onSubmit={(e) => { e.preventDefault(); const v = input.current?.value ?? ""; run(async () => { const r = await addDictionaryItem("client_source", v); if (r.ok && input.current) input.current.value = ""; return r; }); }}>
            <Input ref={input} placeholder="Новый источник" aria-label="Новый источник" />
            <Button type="submit" variant="outline">Добавить</Button>
          </form>
        </CardContent>
      </Card>

      <FormDialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)} title={s ? "Этап" : "Новый этап"}
        onSubmit={(fd) => saveStage(s?.id ?? null, fd)} onDone={() => router.refresh()}>
        {(e) => (
          <FieldGroup>
            <TextField name="name" label="Название" defaultValue={s?.name} error={e.name} required autoFocus />
            <SelectField name="color" label="Цвет" defaultValue={s?.color ?? "blue"}
              options={Object.entries(STAGE_COLORS).map(([v, c]) => ({ value: v, label: <span className="flex items-center gap-2"><StageDot color={v} />{c.label}</span> }))} />
            <SelectField name="kind" label="Тип" defaultValue={s?.kind ?? "open"} options={Object.entries(STAGE_KINDS).map(([v, l]) => ({ value: v, label: l }))} />
          </FieldGroup>
        )}
      </FormDialog>
    </div>
  );
}
