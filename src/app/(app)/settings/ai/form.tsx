"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { clearAiFeedback, saveAiBehaviour } from "@/server/inbox/actions";

type S = { enabled: boolean; analyzeEmails: boolean; autoApply: boolean; maskPii: boolean; assistantEnabled: boolean; autoApplyConfidence: number; instructions: string; monthlyBudgetUsd: number; model: string };

export function AiBehaviourForm({ settings, hasKey, usage, feedbackCount }: { settings: S; hasKey: boolean; usage: { items: number; tokens: number }; feedbackCount: number }) {
  const [v, setV] = useState(settings);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  // Rough estimate at Opus-class prices (input-heavy): ~$5 per 1M tokens blended.
  const estUsd = (usage.tokens / 1_000_000) * 5;
  return (
    <div className="grid gap-4">
      {!hasKey ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">
          Ключ Claude ещё не добавлен — <Link href="/settings/integrations" className="font-medium underline">Настройки → Подключения</Link>.
        </div>
      ) : null}
      <Card>
        <form onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          for (const k of ["enabled", "analyzeEmails", "autoApply", "maskPii", "assistantEnabled"] as const) fd.set(k, String(v[k]));
          start(async () => {
            const r = await saveAiBehaviour(fd);
            setErrors(r.fieldErrors ?? {});
            if (r.ok) toast.success(r.message ?? ""); else if (r.error) toast.error(r.error);
          });
        }}>
          <CardHeader>
            <CardTitle className="flex items-center gap-2"><Sparkles className="size-5 text-primary" />Разбор входящих</CardTitle>
            <CardDescription>Как Claude помогает с письмами, сообщениями из Telegram и файлами</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field orientation="horizontal">
                <Switch id="ai-enabled" checked={v.enabled} onCheckedChange={(x) => setV({ ...v, enabled: x })} />
                <FieldLabel htmlFor="ai-enabled">AI-разбор включён</FieldLabel>
              </Field>
              <Field orientation="horizontal">
                <Switch id="ai-emails" checked={v.analyzeEmails} onCheckedChange={(x) => setV({ ...v, analyzeEmails: x })} disabled={!v.enabled} />
                <div>
                  <FieldLabel htmlFor="ai-emails">Разбирать каждое новое письмо автоматически</FieldLabel>
                  <FieldDescription>Иначе письмо попадёт во «Входящие» без подсказки, разбор — по кнопке.</FieldDescription>
                </div>
              </Field>
              <Field orientation="horizontal">
                <Switch id="ai-auto" checked={v.autoApply} onCheckedChange={(x) => setV({ ...v, autoApply: x })} disabled={!v.enabled} />
                <div>
                  <FieldLabel htmlFor="ai-auto">Применять уверенные разборы без подтверждения</FieldLabel>
                  <FieldDescription>Только если клиент найден в базе с уверенностью не ниже порога. Остальное ждёт вас во «Входящих».</FieldDescription>
                </div>
              </Field>
              <Field orientation="horizontal">
                <Switch id="ai-mask" checked={v.maskPii} onCheckedChange={(x) => setV({ ...v, maskPii: x })} disabled={!v.enabled} />
                <div>
                  <FieldLabel htmlFor="ai-mask">Скрывать персональные данные от Claude (152-ФЗ)</FieldLabel>
                  <FieldDescription>Телефоны, паспорта, номера карт и СНИЛС заменяются метками перед отправкой и возвращаются в ответе. Сканы без распознанного текста при этом не отправляются.</FieldDescription>
                </div>
              </Field>
              <Field orientation="horizontal">
                <Switch id="ai-assistant" checked={v.assistantEnabled} onCheckedChange={(x) => setV({ ...v, assistantEnabled: x })} disabled={!v.enabled} />
                <div>
                  <FieldLabel htmlFor="ai-assistant">Помощник по базе</FieldLabel>
                  <FieldDescription>Раздел «Помощник» и вопросы боту через «?». Видит только то, что доступно сотруднику; ничего не меняет без подтверждения.</FieldDescription>
                </div>
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-threshold">Порог уверенности для автоприменения (0,5–1){v.autoApply ? "" : " — сейчас не используется"}</FieldLabel>
                <Input id="ai-threshold" name="autoApplyConfidence" type="number" step="0.05" min={0.5} max={1} defaultValue={v.autoApplyConfidence} className="max-w-32" aria-invalid={!!errors.autoApplyConfidence} />
                {errors.autoApplyConfidence ? <FieldError>{errors.autoApplyConfidence}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-instructions">Что AI должен знать о компании</FieldLabel>
                <Textarea id="ai-instructions" name="instructions" rows={6} defaultValue={v.instructions} aria-invalid={!!errors.instructions}
                  placeholder={"Например:\nМы — оптовый поставщик сыров «Вкус мира». Клиенты — магазины и рестораны.\nЗаявки на поставку — это сделки. Претензии по качеству — срочные задачи для Ивана.\nПисьма от банков и маркетплейсов — информационные, без клиента."} />
                <FieldDescription>Учитывается при каждом разборе. Исправления, которые вы вносите в предложения, AI тоже учитывает ({feedbackCount} сохранено).</FieldDescription>
                {errors.instructions ? <FieldError>{errors.instructions}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor="ai-budget">Ориентир расходов в месяц, $ (0 — без ориентира)</FieldLabel>
                <Input id="ai-budget" name="monthlyBudgetUsd" type="number" min={0} step="1" defaultValue={v.monthlyBudgetUsd} className="max-w-32" />
                <FieldDescription>
                  В этом месяце разобрано {usage.items}, ≈{usage.tokens.toLocaleString("ru-RU")} токенов (примерно ${estUsd.toFixed(2)} по тарифам Anthropic).
                  {v.monthlyBudgetUsd > 0 && estUsd > v.monthlyBudgetUsd ? <span className="text-destructive"> Ориентир превышен.</span> : null}
                  {" "}Точные расходы — в console.anthropic.com.
                </FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
            <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
            {feedbackCount ? <Button type="button" variant="ghost" onClick={() => confirm("Забыть все исправления, которые учитывает AI?") && start(async () => { const r = await clearAiFeedback(); toast.success(r.message ?? ""); })}>Очистить историю исправлений</Button> : null}
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
