"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { CheckCircle2, Loader2, Pencil, Plus, Trash2, TriangleAlert, Workflow, Zap } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { TimeAgo } from "@/components/app/time-ago";
import { ACTION_LABELS, PRESETS, TRIGGER_LABELS, type RuleInput } from "@/lib/automations";
import { addPreset, deleteRule, runAutomationsNow, saveRule, toggleRule } from "@/server/automations/actions";

type Trigger = RuleInput["trigger"];
type Action = RuleInput["actions"][number];
type Rule = { id: string; name: string; enabled: boolean; trigger: Trigger; actions: Action[]; runCount: number; lastRunAt: string | null };
type Opt = { id: string; name: string };

const sel = "h-9 w-full rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";

function describeTrigger(t: Trigger, stages: (Opt & { kind: string })[]) {
  const base = TRIGGER_LABELS[t.type].replace("N", "days" in t ? String(t.days) : "N");
  if (t.type === "deal.stage_changed") {
    if (t.stageId) return `${base} «${stages.find((s) => s.id === t.stageId)?.name ?? "?"}»`;
    if (t.stageKind) return `${base} «${{ open: "в работе", won: "выиграна", lost: "проиграна" }[t.stageKind]}»`;
  }
  return base;
}

export function AutomationsView({ rules, runs, stages, users, templates, accounts }: {
  rules: Rule[]; runs: { id: string; ruleName: string; ok: boolean; message: string | null; createdAt: string }[];
  stages: (Opt & { kind: string })[]; users: Opt[]; templates: Opt[]; accounts: { id: string; email: string }[];
}) {
  const router = useRouter();
  const [edit, setEdit] = useState<Rule | "new" | null>(null);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const usedPresets = new Set(rules.map((r) => r.name));
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Workflow className="size-5" />Автоматизации</CardTitle>
          <CardDescription>Правила «если → то»: Рюрик сам ставит задачи, напоминает и пишет клиентам. Временные правила проверяются раз в час.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2">
          {rules.length === 0 ? <p className="text-sm text-muted-foreground">Правил пока нет — начните с готового сценария ниже.</p> : rules.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border p-3" data-testid="rule">
              <Switch checked={r.enabled} onCheckedChange={(v) => run(() => toggleRule(r.id, v))} aria-label={`${r.name}: включено`} />
              <div className="min-w-0 flex-1">
                <div className="font-medium">{r.name}</div>
                <div className="text-xs text-muted-foreground">
                  Если: {describeTrigger(r.trigger, stages)} → {r.actions.map((a) => ACTION_LABELS[a.type].toLowerCase()).join(", ")}
                  {r.runCount ? <> · сработало {r.runCount} раз{r.lastRunAt ? <>, последний <TimeAgo date={r.lastRunAt} /></> : null}</> : null}
                </div>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Изменить «${r.name}»`} onClick={() => setEdit(r)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Удалить «${r.name}»`} onClick={() => { if (confirm(`Удалить правило «${r.name}»?`)) run(() => deleteRule(r.id)); }}><Trash2 /></Button>
            </div>
          ))}
          <div className="flex flex-wrap gap-2 pt-2">
            <Button onClick={() => setEdit("new")}><Plus />Своё правило</Button>
            <Button variant="outline" disabled={pending} onClick={() => run(runAutomationsNow)}>{pending ? <Loader2 className="animate-spin" /> : <Zap />}Проверить сейчас</Button>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Готовые сценарии</CardTitle><CardDescription>Добавьте и при необходимости поправьте текст или сроки</CardDescription></CardHeader>
        <CardContent className="grid gap-2 sm:grid-cols-2">
          {PRESETS.map((p) => (
            <div key={p.key} className="flex flex-col gap-2 rounded-xl border p-3">
              <div className="font-medium">{p.rule.name}</div>
              <div className="flex-1 text-xs text-muted-foreground">{p.hint}</div>
              <Button variant="outline" size="sm" className="w-fit" disabled={pending || usedPresets.has(p.rule.name)} onClick={() => run(() => addPreset(p.key))}>
                {usedPresets.has(p.rule.name) ? "Добавлено" : "Добавить"}
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>
      {runs.length ? (
        <Card>
          <CardHeader><CardTitle>Что сработало</CardTitle></CardHeader>
          <CardContent className="grid gap-1 text-sm">
            {runs.map((r) => (
              <div key={r.id} className="flex items-start gap-2">
                {r.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-label="успешно" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" aria-label="ошибка" />}
                <span className="min-w-0 flex-1"><span className="font-medium">{r.ruleName}</span> — {r.message}</span>
                <span className="shrink-0 text-xs text-muted-foreground"><TimeAgo date={r.createdAt} /></span>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}
      {edit ? (
        <RuleDialog initial={edit === "new" ? null : edit} onClose={() => setEdit(null)} stages={stages} users={users} templates={templates} accounts={accounts} />
      ) : null}
    </div>
  );
}

const EMPTY_ACTION: Record<Action["type"], Action> = {
  create_task: { type: "create_task", title: "", dueInDays: 1, assignee: "owner" },
  notify: { type: "notify", text: "", to: "owner" },
  send_email: { type: "send_email", templateId: "", accountId: "" },
  set_stage: { type: "set_stage", stageId: "" },
  assign_owner: { type: "assign_owner", userId: "" },
  add_note: { type: "add_note", text: "" },
};

function RuleDialog({ initial, onClose, stages, users, templates, accounts }: {
  initial: Rule | null; onClose: () => void; stages: (Opt & { kind: string })[]; users: Opt[]; templates: Opt[]; accounts: { id: string; email: string }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(initial?.name ?? "");
  const [trigger, setTrigger] = useState<Trigger>(initial?.trigger ?? { type: "client.created" });
  const [actions, setActions] = useState<Action[]>(initial?.actions ?? [EMPTY_ACTION.create_task]);
  const [pending, start] = useTransition();
  const setAction = (i: number, a: Action) => setActions(actions.map((x, j) => (j === i ? a : x)));
  const userOpts = (extra: [string, string][]) => [...extra, ...users.map((u) => [u.id, u.name] as [string, string])];
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{initial ? "Изменить правило" : "Новое правило"}</DialogTitle>
          <DialogDescription>В текстах можно использовать {"{клиент}"}, {"{сделка}"}, {"{сумма}"}, {"{счёт}"}, {"{дней}"}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Field><FieldLabel htmlFor="rule-name">Название</FieldLabel><Input id="rule-name" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field>
            <FieldLabel htmlFor="rule-trigger">Если</FieldLabel>
            <select id="rule-trigger" className={sel} value={trigger.type} onChange={(e) => {
              const t = e.target.value as Trigger["type"];
              setTrigger(t === "mail.no_reply" ? { type: t, days: 1 } : t === "deal.idle" ? { type: t, days: 14 } : t === "invoice.overdue" ? { type: t, days: 3 } : t === "deal.stage_changed" ? { type: t, stageKind: "won" } : { type: t } as Trigger);
            }}>
              {Object.entries(TRIGGER_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          {"days" in trigger ? (
            <Field className="max-w-40"><FieldLabel htmlFor="rule-days">N, дней</FieldLabel>
              <Input id="rule-days" type="number" min={0} value={trigger.days} onChange={(e) => setTrigger({ ...trigger, days: Number(e.target.value) } as Trigger)} /></Field>
          ) : null}
          {trigger.type === "deal.stage_changed" ? (
            <Field>
              <FieldLabel htmlFor="rule-stage">Этап</FieldLabel>
              <select id="rule-stage" className={sel} value={trigger.stageId ? `id:${trigger.stageId}` : `kind:${trigger.stageKind ?? ""}`}
                onChange={(e) => { const [k, v] = e.target.value.split(":"); setTrigger(k === "id" ? { type: "deal.stage_changed", stageId: v } : { type: "deal.stage_changed", stageKind: (v || null) as "won" | null }); }}>
                <option value="kind:won">Любой этап «выиграна»</option>
                <option value="kind:lost">Любой этап «проиграна»</option>
                <option value="kind:">Любой этап</option>
                {stages.map((s) => <option key={s.id} value={`id:${s.id}`}>{s.name}</option>)}
              </select>
            </Field>
          ) : null}
          <div className="grid gap-3">
            <div className="text-sm font-medium">То</div>
            {actions.map((a, i) => (
              <div key={i} className="grid gap-2 rounded-xl border p-3" data-testid="rule-action">
                <div className="flex gap-2">
                  <select className={sel} value={a.type} aria-label={`Действие ${i + 1}`} onChange={(e) => setAction(i, EMPTY_ACTION[e.target.value as Action["type"]])}>
                    {Object.entries(ACTION_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                  </select>
                  <Button variant="ghost" size="icon" aria-label={`Удалить действие ${i + 1}`} onClick={() => setActions(actions.filter((_, j) => j !== i))}><Trash2 /></Button>
                </div>
                {a.type === "create_task" ? (
                  <>
                    <Input value={a.title} onChange={(e) => setAction(i, { ...a, title: e.target.value })} placeholder="Текст задачи" aria-label="Текст задачи" />
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="grid gap-1 text-xs text-muted-foreground">Срок через, дней<Input type="number" min={0} value={a.dueInDays} onChange={(e) => setAction(i, { ...a, dueInDays: Number(e.target.value) })} /></label>
                      <label className="grid gap-1 text-xs text-muted-foreground">Кому
                        <select className={sel} value={a.assignee} onChange={(e) => setAction(i, { ...a, assignee: e.target.value })}>
                          {userOpts([["owner", "Ответственному"]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                    </div>
                  </>
                ) : a.type === "notify" ? (
                  <>
                    <Input value={a.text} onChange={(e) => setAction(i, { ...a, text: e.target.value })} placeholder="Текст уведомления" aria-label="Текст уведомления" />
                    <select className={sel} value={a.to} aria-label="Кому" onChange={(e) => setAction(i, { ...a, to: e.target.value })}>
                      {userOpts([["owner", "Ответственному"], ["admins", "Администраторам"]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </>
                ) : a.type === "add_note" ? (
                  <Input value={a.text} onChange={(e) => setAction(i, { ...a, text: e.target.value })} placeholder="Текст заметки" aria-label="Текст заметки" />
                ) : a.type === "set_stage" ? (
                  <select className={sel} value={a.stageId} aria-label="Этап" onChange={(e) => setAction(i, { ...a, stageId: e.target.value })}>
                    <option value="">Выберите этап</option>
                    {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                ) : a.type === "assign_owner" ? (
                  <select className={sel} value={a.userId} aria-label="Ответственный" onChange={(e) => setAction(i, { ...a, userId: e.target.value })}>
                    <option value="">Выберите сотрудника</option>
                    {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select className={sel} value={a.templateId} aria-label="Шаблон письма" onChange={(e) => setAction(i, { ...a, templateId: e.target.value })}>
                      <option value="">Шаблон письма</option>
                      {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                    <select className={sel} value={a.accountId} aria-label="С какого ящика" onChange={(e) => setAction(i, { ...a, accountId: e.target.value })}>
                      <option value="">С какого ящика</option>
                      {accounts.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
                    </select>
                    <FieldDescription className="sm:col-span-2">Письмо уйдёт основному контакту клиента. Используйте осторожно.</FieldDescription>
                  </div>
                )}
              </div>
            ))}
            {actions.length < 6 ? <Button variant="outline" size="sm" className="w-fit" onClick={() => setActions([...actions, EMPTY_ACTION.notify])}><Plus />Действие</Button> : null}
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Отмена</Button>
          <Button disabled={pending} onClick={() => start(async () => {
            const r = await saveRule(initial?.id ?? null, { name, enabled: initial?.enabled ?? true, trigger, actions });
            (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
            if (r.ok) { onClose(); router.refresh(); }
          })}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
