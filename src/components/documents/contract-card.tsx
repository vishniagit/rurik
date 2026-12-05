"use client";

import { useAi } from "@/components/app/ai-context";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { FileSignature, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { ContractTerms } from "@/db/schema";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { analyzeContractNow, saveContractTerms } from "@/server/documents/actions";

/** Document page: contract end date, amount and auto-renewal — found by Claude or set by hand. */
export function ContractCard({ docId, terms, maybeContract, daysLeft }: { docId: string; terms: ContractTerms | null; maybeContract: boolean; daysLeft: number | null }) {
  const ai = useAi();
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [v, setV] = useState({ endsOn: terms?.endsOn ?? "", autoRenewal: terms?.autoRenewal ?? false, noticeDays: terms?.noticeDays?.toString() ?? "", amount: terms?.amount?.toString() ?? "" });
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); if (r.ok) { setEdit(false); router.refresh(); } });
  if (!terms && !maybeContract && !edit) {
    return <Button variant="ghost" size="sm" className="justify-start" onClick={() => setEdit(true)}><FileSignature />Это договор — указать срок</Button>;
  }
  return (
    <Card className="gap-3" data-testid="contract-card">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="flex items-center gap-2 text-sm"><FileSignature className="size-4" />Договор</CardTitle>
        {!edit ? <Button variant="ghost" size="sm" onClick={() => setEdit(true)}>Изменить</Button> : null}
      </CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {edit ? (
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); run(() => saveContractTerms(docId, {
            endsOn: v.endsOn || null, autoRenewal: v.autoRenewal, noticeDays: v.noticeDays ? Number(v.noticeDays) : null, amount: v.amount ? Number(v.amount.replace(",", ".")) : null,
          })); }}>
            <Field><FieldLabel htmlFor="ct-end">Действует до</FieldLabel><Input id="ct-end" type="date" value={v.endsOn} onChange={(e) => setV({ ...v, endsOn: e.target.value })} /></Field>
            <Field><FieldLabel htmlFor="ct-sum">Сумма, ₽</FieldLabel><Input id="ct-sum" inputMode="decimal" value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
            <Field orientation="horizontal"><Switch id="ct-auto" checked={v.autoRenewal} onCheckedChange={(x) => setV({ ...v, autoRenewal: x })} /><FieldLabel htmlFor="ct-auto">Продлевается автоматически</FieldLabel></Field>
            {v.autoRenewal ? <Field><FieldLabel htmlFor="ct-notice">Уведомить о расторжении за, дней</FieldLabel><Input id="ct-notice" type="number" min={0} value={v.noticeDays} onChange={(e) => setV({ ...v, noticeDays: e.target.value })} /></Field> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(false)}>Отмена</Button>
              {terms ? <Button type="button" size="sm" variant="ghost" onClick={() => run(() => saveContractTerms(docId, null))}>Не договор</Button> : null}
            </div>
          </form>
        ) : terms ? (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              {terms.number ? <><dt className="text-muted-foreground">Номер</dt><dd>{terms.number}</dd></> : null}
              {terms.signedOn ? <><dt className="text-muted-foreground">Заключён</dt><dd>{formatDate(terms.signedOn)}</dd></> : null}
              <dt className="text-muted-foreground">Действует до</dt>
              <dd className={daysLeft !== null && daysLeft <= 30 ? "font-medium text-destructive" : ""} data-testid="contract-end">
                {terms.endsOn ? `${formatDate(terms.endsOn)}${daysLeft !== null ? (daysLeft >= 0 ? ` · осталось ${daysLeft} дн.` : " · истёк") : ""}` : "не указано"}
              </dd>
              {terms.amount != null ? <><dt className="text-muted-foreground">Сумма</dt><dd className="tabular">{formatMoney(terms.amount)}</dd></> : null}
              <dt className="text-muted-foreground">Продление</dt><dd>{terms.autoRenewal ? `автоматически${terms.noticeDays ? `, уведомить за ${terms.noticeDays} дн.` : ""}` : "нет"}</dd>
              {terms.counterparty ? <><dt className="text-muted-foreground">Сторона</dt><dd>{terms.counterparty}</dd></> : null}
            </dl>
            {terms.subject ? <p className="text-xs text-muted-foreground">{terms.subject}</p> : null}
            <p className="text-xs text-muted-foreground">{terms.source === "ai" ? "Найдено Claude в тексте" : "Указано вручную"}. За 30 и за 7 дней до окончания придёт напоминание.</p>
          </>
        ) : (
          <p className="text-muted-foreground">Похоже на договор, но срок ещё не определён.</p>
        )}
        {!edit && ai ? (
          <Button variant="outline" size="sm" className="w-fit" disabled={pending} onClick={() => run(() => analyzeContractNow(docId))}>
            {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}{terms ? "Найти условия заново" : "Найти условия (Claude)"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
