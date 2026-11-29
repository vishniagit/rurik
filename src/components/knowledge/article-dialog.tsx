"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import { saveArticle } from "@/server/knowledge/actions";

export type ArticleValue = { id: string; title: string; category: string; body: string; pinned: boolean };

export function ArticleButton({ article, categories }: { article?: ArticleValue; categories: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      {article ? <Button variant="outline" size="sm" onClick={() => setOpen(true)}><Pencil />Изменить</Button> : <Button onClick={() => setOpen(true)}><Plus />Статья</Button>}
      <FormDialog wide open={open} onOpenChange={setOpen} title={article ? "Статья" : "Новая статья"}
        onSubmit={(fd) => saveArticle(article?.id ?? null, fd)}
        onDone={(r) => { if (!article && r.data) router.push(`/knowledge/${r.data.id}`); else router.refresh(); }}>
        {(errors) => (
          <FieldGroup>
            <TextField name="title" label="Название" defaultValue={article?.title} error={errors.title} placeholder="Как подготовиться к первой консультации" />
            <Field>
              <FieldLabel htmlFor="kb-category">Раздел</FieldLabel>
              <Input id="kb-category" name="category" defaultValue={article?.category} list="kb-categories" placeholder="Например: Ответы клиентам" maxLength={60} />
              <datalist id="kb-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </Field>
            <Field>
              <FieldLabel htmlFor="kb-body">Текст</FieldLabel>
              <Textarea id="kb-body" name="body" rows={12} defaultValue={article?.body} aria-invalid={!!errors.body} />
              {errors.body ? <FieldError>{errors.body}</FieldError> : null}
              <p className="text-xs text-muted-foreground">Пустая строка разделяет абзацы, «- » начинает список, **так** выделяется жирным</p>
            </Field>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="pinned" defaultChecked={article?.pinned} className="size-4 accent-primary" />Закрепить вверху списка
            </label>
          </FieldGroup>
        )}
      </FormDialog>
    </>
  );
}
