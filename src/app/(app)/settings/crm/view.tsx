"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { FormDialog } from "@/components/crm/form-dialog";
import { SelectField, TextField } from "@/components/crm/fields";
import { VAT_RATES } from "@/lib/billing/calc";
import { FORMAT_LABELS, formatMinutes } from "@/lib/consulting/labels";
import { deleteConsultationType, deleteCustomField, saveConsultationType, saveCrmSettings, saveCustomField } from "@/server/consulting/actions";
import { addDictionaryItem, removeDictionaryItem } from "@/server/crm-actions";

type Type = { id: string; name: string; durationMin: number; price: string; vat: string; active: boolean };
type CField = { id: string; entity: "client" | "deal"; label: string; type: "text" | "number" | "date" | "select" | "checkbox"; options: string[]; required: boolean; active: boolean };
type Settings = { noShowBillable: boolean; askLossReason: boolean; servicesOnly: boolean; lowPackageHours: number; defaultFormat: keyof typeof FORMAT_LABELS };

const FIELD_TYPES = { text: "Текст", number: "Число", date: "Дата", select: "Список", checkbox: "Да / нет" } as const;
const ENTITY = { client: "Клиент", deal: "Сделка" } as const;
const sel = "h-9 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";

export function CrmSettingsView({ types, fields, reasons, settings, defaultVat }: { defaultVat: string; types: Type[]; fields: CField[]; reasons: { id: string; value: string }[]; settings: Settings }) {
  const router = useRouter();
  const [type, setType] = useState<Type | "new" | null>(null);
  const [field, setField] = useState<CField | "new" | null>(null);
  const [s, setS] = useState(settings);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); if (r.message || r.error) (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const t = type === "new" ? null : type;
  const f = field === "new" ? null : field;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader><CardTitle>Типы консультаций</CardTitle><CardDescription>Длительность и цена подставляются при записи клиента</CardDescription></CardHeader>
        <CardContent className="grid gap-2">
          {types.length === 0 ? <p className="text-sm text-muted-foreground">Пока нет. Например: «Первичная консультация, 60 мин» и «Повторная, 30 мин».</p> : types.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5" data-testid="consultation-type">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{x.name}{!x.active ? <span className="ml-2 text-xs text-muted-foreground">выключен</span> : null}</div>
                <div className="text-xs text-muted-foreground">{formatMinutes(x.durationMin)} · {new Intl.NumberFormat("ru-RU").format(Number(x.price))} ₽</div>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Изменить «${x.name}»`} onClick={() => setType(x)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Удалить «${x.name}»`} onClick={() => { if (confirm(`Удалить тип «${x.name}»?`)) run(() => deleteConsultationType(x.id)); }}><Trash2 /></Button>
            </div>
          ))}
          <Button className="w-fit" onClick={() => setType("new")}><Plus />Тип консультации</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Свои поля</CardTitle><CardDescription>Дополнительные поля в карточке клиента и сделки</CardDescription></CardHeader>
        <CardContent className="grid gap-2">
          {fields.map((x) => (
            <div key={x.id} className="flex flex-wrap items-center gap-3 rounded-lg border p-2.5" data-testid="custom-field">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{x.label}{!x.active ? <span className="ml-2 text-xs text-muted-foreground">скрыто</span> : null}</div>
                <div className="text-xs text-muted-foreground">{ENTITY[x.entity]} · {FIELD_TYPES[x.type]}{x.required ? " · обязательное" : ""}{x.options.length ? ` · ${x.options.join(", ")}` : ""}</div>
              </div>
              <Button variant="ghost" size="icon-sm" aria-label={`Изменить «${x.label}»`} onClick={() => setField(x)}><Pencil /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={`Удалить «${x.label}»`} onClick={() => { if (confirm(`Удалить поле «${x.label}»? Значения в карточках перестанут показываться.`)) run(() => deleteCustomField(x.id)); }}><Trash2 /></Button>
            </div>
          ))}
          <Button className="w-fit" variant="outline" onClick={() => setField("new")}><Plus />Поле</Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Причины отказа</CardTitle><CardDescription>Выбираются, когда сделка переходит в проигранные</CardDescription></CardHeader>
        <CardContent className="grid gap-3">
          <div className="flex flex-wrap gap-2">
            {reasons.map((r) => (
              <span key={r.id} className="inline-flex items-center gap-1 rounded-full border py-0.5 pr-1 pl-2.5 text-sm">
                {r.value}
                <Button variant="ghost" size="icon-xs" className="rounded-full" aria-label={`Убрать «${r.value}»`} onClick={() => run(() => removeDictionaryItem(r.id))}><X /></Button>
              </span>
            ))}
          </div>
          <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (!reason.trim()) return; run(() => addDictionaryItem("deal_loss_reason", reason)); setReason(""); }}>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Например: дорого" aria-label="Новая причина отказа" />
            <Button type="submit" variant="outline">Добавить</Button>
          </form>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Правила</CardTitle></CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal"><Switch id="crm-services" checked={s.servicesOnly} onCheckedChange={(x) => setS({ ...s, servicesOnly: x })} /><div><FieldLabel htmlFor="crm-services">Только услуги</FieldLabel><FieldDescription>В каталоге и документах нет товаров.</FieldDescription></div></Field>
            <Field orientation="horizontal"><Switch id="crm-loss" checked={s.askLossReason} onCheckedChange={(x) => setS({ ...s, askLossReason: x })} /><FieldLabel htmlFor="crm-loss">Спрашивать причину отказа</FieldLabel></Field>
            <Field orientation="horizontal"><Switch id="crm-noshow" checked={s.noShowBillable} onCheckedChange={(x) => setS({ ...s, noShowBillable: x })} /><div><FieldLabel htmlFor="crm-noshow">Неявка оплачивается</FieldLabel><FieldDescription>Если клиент не пришёл, время спишется из абонемента или попадёт в счёт.</FieldDescription></div></Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field><FieldLabel htmlFor="crm-low">Предупреждать, когда в абонементе осталось, ч</FieldLabel><Input id="crm-low" type="number" step="0.5" min={0} value={s.lowPackageHours} onChange={(e) => setS({ ...s, lowPackageHours: Number(e.target.value) })} className="max-w-32" /></Field>
              <Field><FieldLabel htmlFor="crm-format">Формат по умолчанию</FieldLabel>
                <select id="crm-format" className={`${sel} max-w-52`} value={s.defaultFormat} onChange={(e) => setS({ ...s, defaultFormat: e.target.value as Settings["defaultFormat"] })}>
                  {Object.entries(FORMAT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
              </Field>
            </div>
            <Button className="w-fit" disabled={pending} onClick={() => run(() => saveCrmSettings(s))}>Сохранить правила</Button>
          </FieldGroup>
        </CardContent>
      </Card>
      <FormDialog open={!!type} onOpenChange={(o) => !o && setType(null)} title={t ? "Изменить тип" : "Новый тип консультации"} onSubmit={(fd) => saveConsultationType(t?.id ?? null, fd)} onDone={() => router.refresh()}>
        {(e) => (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <TextField className="sm:col-span-2" name="name" label="Название" defaultValue={t?.name ?? ""} error={e.name} required autoFocus />
            <TextField name="durationMin" label="Длительность, мин" type="number" defaultValue={String(t?.durationMin ?? 60)} error={e.durationMin} />
            <TextField name="price" label="Цена, ₽" inputMode="decimal" defaultValue={t?.price ?? "0"} error={e.price} />
            <SelectField name="vatRate" label="НДС" defaultValue={t?.vat ?? defaultVat} options={VAT_RATES.map((r) => ({ value: r.value, label: r.label }))} />
            <Field orientation="horizontal"><Switch id="ct-on" name="active" defaultChecked={t?.active ?? true} /><FieldLabel htmlFor="ct-on">Доступен для записи</FieldLabel></Field>
          </FieldGroup>
        )}
      </FormDialog>
      <FormDialog open={!!field} onOpenChange={(o) => !o && setField(null)} title={f ? "Изменить поле" : "Новое поле"} onSubmit={(fd) => saveCustomField(f?.id ?? null, fd)} onDone={() => router.refresh()}>
        {(e) => (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <TextField className="sm:col-span-2" name="label" label="Название поля" defaultValue={f?.label ?? ""} error={e.label} required autoFocus />
            {f ? <><input type="hidden" name="entity" value={f.entity} /><input type="hidden" name="type" value={f.type} /></> : (
              <>
                <SelectField name="entity" label="Где" defaultValue="client" options={Object.entries(ENTITY).map(([value, label]) => ({ value, label }))} />
                <SelectField name="type" label="Тип" defaultValue="text" options={Object.entries(FIELD_TYPES).map(([value, label]) => ({ value, label }))} />
              </>
            )}
            <TextField className="sm:col-span-2" multiline name="options" label="Варианты списка (по одному в строке)" defaultValue={f?.options.join("\n") ?? ""} error={e.options} />
            <Field orientation="horizontal"><Switch id="cf-req" name="required" defaultChecked={f?.required ?? false} /><FieldLabel htmlFor="cf-req">Обязательное</FieldLabel></Field>
            <Field orientation="horizontal"><Switch id="cf-on" name="active" defaultChecked={f?.active ?? true} /><FieldLabel htmlFor="cf-on">Показывать</FieldLabel></Field>
          </FieldGroup>
        )}
      </FormDialog>
    </div>
  );
}
