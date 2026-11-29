"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import type { MailRuleActions, MailRuleConditions } from "@/db/schema";
import { LABEL_COLORS, labelChip, type MailLabel } from "@/lib/mail/labels";
import { cn } from "@/lib/utils";
import { deleteLabel, deleteMailRule, saveLabel, saveMailRule } from "@/server/mail/extras";

type Rule = { id: string; name: string; enabled: boolean; conditions: MailRuleConditions; actions: MailRuleActions; matched: number };
const sel = "h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";
const FLAGS = [
  ["markRead", "Отметить прочитанным"], ["close", "Закрыть переписку"], ["archive", "Убрать в архив"], ["skipInbox", "Не разбирать во «Входящих»"], ["notify", "Уведомить ответственного"],
] as const;

export function MailRulesView({ labels, rules, accounts, users }: { labels: MailLabel[]; rules: Rule[]; accounts: { id: string; email: string }[]; users: { id: string; name: string }[] }) {
  const router = useRouter();
  const [label, setLabel] = useState<MailLabel | "new" | null>(null);
  const [rule, setRule] = useState<Rule | "new" | null>(null);
  const [, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const l = label === "new" ? null : label;
  const r = rule === "new" ? null : rule;

  const describe = (x: Rule) => {
    const c = x.conditions;
    const a = x.actions;
    const when = [c.from && `от «${c.from}»`, c.to && `кому «${c.to}»`, c.subject && `в теме «${c.subject}»`, c.body && `в тексте «${c.body}»`, c.accountId && `ящик ${accounts.find((y) => y.id === c.accountId)?.email ?? "—"}`].filter(Boolean).join(", ");
    const then = [
      a.labelId && `метка «${labels.find((y) => y.id === a.labelId)?.name ?? "удалена"}»`,
      a.assigneeId && `ответственный ${users.find((y) => y.id === a.assigneeId)?.name ?? "—"}`,
      ...FLAGS.map(([k, title]) => a[k] && title.toLowerCase()),
    ].filter(Boolean).join(", ");
    return `Если ${when} → ${then}`;
  };

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader><CardTitle>Метки</CardTitle><CardDescription>Помечают переписки; по метке можно отфильтровать почту</CardDescription></CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {labels.length === 0 ? <p className="text-sm text-muted-foreground">Меток пока нет. Например: «Новый запрос», «Оплата», «Документы».</p> : labels.map((x) => (
              <span key={x.id} className={cn("inline-flex items-center gap-0.5 rounded-full py-0.5 pr-1 pl-2.5 text-sm", labelChip(x.color))} data-testid="mail-label">
                {x.name}
                <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Изменить метку «${x.name}»`} onClick={() => setLabel(x)}><Pencil /></Button>
                <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Удалить метку «${x.name}»`} onClick={() => { if (confirm(`Удалить метку «${x.name}»?`)) run(() => deleteLabel(x.id)); }}><Trash2 /></Button>
              </span>
            ))}
          </div>
          <Button className="w-fit" variant="outline" onClick={() => setLabel("new")}><Plus />Метка</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Правила для входящих</CardTitle><CardDescription>Применяются к новым письмам по порядку. Старые письма не трогаются.</CardDescription></CardHeader>
        <CardContent className="grid gap-2">
          {rules.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5" data-testid="mail-rule">
              <Switch checked={x.enabled} aria-label={`Включить правило «${x.name}»`} onCheckedChange={(v) => run(() => saveMailRule(x.id, { name: x.name, enabled: v, conditions: x.conditions, actions: x.actions }))} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{x.name}</div>
                <div className="text-xs text-muted-foreground">{describe(x)} · сработало: {x.matched}</div>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Изменить «${x.name}»`} onClick={() => setRule(x)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Удалить «${x.name}»`} onClick={() => { if (confirm(`Удалить правило «${x.name}»?`)) run(() => deleteMailRule(x.id)); }}><Trash2 /></Button>
            </div>
          ))}
          <Button className="w-fit" onClick={() => setRule("new")}><Plus />Правило</Button>
        </CardContent>
      </Card>

      <FormDialog key={`l-${l?.id ?? "new"}`} open={!!label} onOpenChange={(o) => !o && setLabel(null)} title={l ? "Метка" : "Новая метка"}
        onSubmit={async (fd) => { const res = await saveLabel(l?.id ?? null, String(fd.get("name") ?? ""), String(fd.get("color") ?? "slate")); return { ok: res.ok, error: res.error, message: res.message }; }}
        onDone={() => router.refresh()}>
        {() => (
          <FieldGroup>
            <TextField name="name" label="Название" defaultValue={l?.name} maxLength={40} />
            <Field>
              <FieldLabel htmlFor="label-color">Цвет</FieldLabel>
              <select id="label-color" name="color" defaultValue={l?.color ?? "blue"} className={sel}>
                {Object.entries(LABEL_COLORS).map(([v, c]) => <option key={v} value={v}>{c.title}</option>)}
              </select>
            </Field>
          </FieldGroup>
        )}
      </FormDialog>

      <FormDialog key={`r-${r?.id ?? "new"}`} wide open={!!rule} onOpenChange={(o) => !o && setRule(null)} title={r ? "Правило" : "Новое правило"}
        description="Все заполненные условия должны совпасть. Несколько вариантов в одном поле разделяйте точкой с запятой."
        onSubmit={async (fd) => {
          const s = (k: string) => String(fd.get(k) ?? "").trim() || undefined;
          const res = await saveMailRule(r?.id ?? null, {
            name: s("name") ?? "", enabled: r?.enabled ?? true,
            conditions: { from: s("from"), to: s("to"), subject: s("subject"), body: s("body"), accountId: s("accountId") ?? null },
            actions: { labelId: s("labelId") ?? null, assigneeId: s("assigneeId") ?? null, ...Object.fromEntries(FLAGS.map(([k]) => [k, fd.get(k) === "on"])) },
          });
          return { ok: res.ok, error: res.error, message: res.message };
        }}
        onDone={() => router.refresh()}>
        {() => (
          <FieldGroup>
            <TextField name="name" label="Название правила" defaultValue={r?.name} placeholder="Заявки с сайта" />
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField name="from" label="От кого содержит" defaultValue={r?.conditions.from} placeholder="@сайт.ру" />
              <TextField name="to" label="Кому содержит" defaultValue={r?.conditions.to} />
              <TextField name="subject" label="Тема содержит" defaultValue={r?.conditions.subject} placeholder="заявка; запись" />
              <TextField name="body" label="Текст содержит" defaultValue={r?.conditions.body} />
              <Field>
                <FieldLabel htmlFor="rule-account">Ящик</FieldLabel>
                <select id="rule-account" name="accountId" defaultValue={r?.conditions.accountId ?? ""} className={sel}>
                  <option value="">Любой</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="rule-label">Поставить метку</FieldLabel>
                <select id="rule-label" name="labelId" defaultValue={r?.actions.labelId ?? ""} className={sel}>
                  <option value="">Не ставить</option>
                  {labels.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </Field>
              <Field>
                <FieldLabel htmlFor="rule-assignee">Назначить ответственного</FieldLabel>
                <select id="rule-assignee" name="assigneeId" defaultValue={r?.actions.assigneeId ?? ""} className={sel}>
                  <option value="">Не назначать</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid gap-2">
              {FLAGS.map(([k, title]) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name={k} defaultChecked={!!r?.actions[k]} className="size-4 accent-primary" />{title}
                </label>
              ))}
            </div>
          </FieldGroup>
        )}
      </FormDialog>
    </div>
  );
}
