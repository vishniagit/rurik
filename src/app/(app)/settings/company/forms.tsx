"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { Building2, Download, FileText, ImageUp, Loader2, RotateCcw, Search, Stamp, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { TextField } from "@/components/crm/fields";
import { useFormAction } from "@/hooks/use-form-action";
import { KIND_LABELS } from "@/lib/billing/calc";
import { removeBranding, resetTemplate, saveBillingSettings, saveCompany, uploadBranding, uploadTemplate } from "@/server/billing/actions";
import { lookupBank, lookupInn } from "@/server/dadata-actions";

type R = { ok: boolean; error?: string; message?: string; fieldErrors?: Record<string, string> };
type Company = {
  name: string; legalName: string; inn: string; kpp: string; ogrn: string; address: string; bankName: string; bic: string; corrAccount: string; account: string;
  director: string; directorPost: string; accountant: string; phone: string; email: string; website: string; vatMode: "none" | "vat"; vatRate: number;
};

function useSave(action: (prev: unknown, form: FormData) => Promise<R>) {
  return useFormAction<R>(async (prev, form) => {
    const r = await action(prev, form);
    if (r.ok) toast.success(r.message ?? "Сохранено");
    else if (r.error) toast.error(r.error);
    else toast.error("Проверьте поля");
    return r;
  });
}

export function CompanyForm({ initial, canLookup }: { initial: Company; canLookup: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, action, pending] = useSave(saveCompany);
  const [busy, start] = useTransition();
  const [vatMode, setVatMode] = useState(initial.vatMode);
  const e = state?.fieldErrors ?? {};
  const set = (name: string, v: string | null | undefined) => {
    const el = formRef.current?.elements.namedItem(name) as HTMLInputElement | null;
    if (el && v) el.value = v;
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Building2 className="size-5" />Ваша компания</CardTitle>
        <CardDescription>Подставляются в счета, КП, акты и договоры, а также в QR-код для оплаты</CardDescription>
      </CardHeader>
      <form ref={formRef} onSubmit={action}>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <TextField name="inn" label="ИНН" defaultValue={initial.inn} inputMode="numeric" error={e.inn} />
              {canLookup ? (
                <Button type="button" variant="outline" size="sm" className="w-fit" disabled={busy} onClick={() => start(async () => {
                  const r = await lookupInn((formRef.current?.elements.namedItem("inn") as HTMLInputElement).value);
                  if (!r.ok || !r.data) { toast.error(r.error ?? ""); return; }
                  set("name", r.data.name); set("legalName", r.data.legalName); set("kpp", r.data.kpp); set("ogrn", r.data.ogrn); set("address", r.data.address);
                  set("director", r.data.director); set("directorPost", r.data.directorPost);
                  toast.success("Заполнено из реестра");
                })}>{busy ? <Loader2 className="animate-spin" /> : <Search />}Заполнить по ИНН</Button>
              ) : null}
            </div>
            <TextField name="kpp" label="КПП" defaultValue={initial.kpp} inputMode="numeric" error={e.kpp} />
            <TextField name="name" label="Краткое название" defaultValue={initial.name} placeholder="ООО «Ромашка»" error={e.name} />
            <TextField name="legalName" label="Полное название" defaultValue={initial.legalName} placeholder="Общество с ограниченной ответственностью «Ромашка»" error={e.legalName} />
            <TextField name="ogrn" label="ОГРН / ОГРНИП" defaultValue={initial.ogrn} inputMode="numeric" error={e.ogrn} />
            <TextField name="address" label="Юридический адрес" defaultValue={initial.address} error={e.address} />
            <TextField name="director" label="Руководитель (ФИО)" defaultValue={initial.director} error={e.director} />
            <TextField name="directorPost" label="Должность руководителя" defaultValue={initial.directorPost} error={e.directorPost} />
            <TextField name="accountant" label="Главный бухгалтер" defaultValue={initial.accountant} placeholder="если нет — подпишет руководитель" error={e.accountant} />
            <TextField name="phone" label="Телефон" defaultValue={initial.phone} error={e.phone} />
            <TextField name="email" label="Email" defaultValue={initial.email} error={e.email} />
            <TextField name="website" label="Сайт" defaultValue={initial.website} error={e.website} />
            <div className="sm:col-span-2 mt-2 text-sm font-medium">Банк</div>
            <div className="grid gap-2">
              <TextField name="bic" label="БИК" defaultValue={initial.bic} inputMode="numeric" error={e.bic} />
              {canLookup ? (
                <Button type="button" variant="outline" size="sm" className="w-fit" disabled={busy} onClick={() => start(async () => {
                  const r = await lookupBank((formRef.current?.elements.namedItem("bic") as HTMLInputElement).value);
                  if (!r.ok || !r.data) { toast.error(r.error ?? ""); return; }
                  set("bankName", r.data.name); set("corrAccount", r.data.corrAccount);
                  toast.success(r.data.name);
                })}><Search />Найти банк по БИК</Button>
              ) : null}
            </div>
            <TextField name="bankName" label="Банк" defaultValue={initial.bankName} error={e.bankName} />
            <TextField name="account" label="Расчётный счёт" defaultValue={initial.account} inputMode="numeric" error={e.account} />
            <TextField name="corrAccount" label="Корр. счёт" defaultValue={initial.corrAccount} inputMode="numeric" error={e.corrAccount} />
            <div className="sm:col-span-2 mt-2 text-sm font-medium">Налог</div>
            <div role="radiogroup" aria-label="НДС" className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <input type="hidden" name="vatMode" value={vatMode} />
              <Button type="button" size="sm" role="radio" aria-checked={vatMode === "none"} variant={vatMode === "none" ? "default" : "outline"} onClick={() => setVatMode("none")}>Без НДС (УСН, ИП)</Button>
              <Button type="button" size="sm" role="radio" aria-checked={vatMode === "vat"} variant={vatMode === "vat" ? "default" : "outline"} onClick={() => setVatMode("vat")}>С НДС</Button>
              {vatMode === "vat" ? (
                <select name="vatRate" defaultValue={String(initial.vatRate)} aria-label="Ставка НДС по умолчанию" className="h-8 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30">
                  {[22, 10, 7, 5, 0].map((r) => <option key={r} value={r}>{r}%</option>)}
                </select>
              ) : <input type="hidden" name="vatRate" value={String(initial.vatRate)} />}
            </div>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить реквизиты</Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const IMAGES = [
  { name: "logo", label: "Логотип", hint: "в шапке документов" },
  { name: "stamp", label: "Печать", hint: "PNG с прозрачным фоном" },
  { name: "sign", label: "Подпись руководителя", hint: "PNG с прозрачным фоном" },
] as const;

export function BrandingCard({ has }: { has: Record<"logo" | "stamp" | "sign", boolean> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [bust, setBust] = useState(0);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Stamp className="size-5" />Логотип, печать и подпись</CardTitle>
        <CardDescription>Необязательно. Факсимильные печать и подпись подходят для счетов и КП; акты и договоры обычно подписывают вживую.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3 sm:grid-cols-3">
        {IMAGES.map((img) => (
          <div key={img.name} className="grid content-start gap-2 rounded-xl border p-3">
            <div className="text-sm font-medium">{img.label}</div>
            <div className="text-xs text-muted-foreground">{img.hint}</div>
            <div className="flex h-24 items-center justify-center rounded-lg bg-[repeating-conic-gradient(var(--muted)_0_25%,transparent_0_50%)] bg-[length:16px_16px]">
              {has[img.name] ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={`/api/billing/branding/${img.name}?v=${bust}`} alt={img.label} className="max-h-20 max-w-full object-contain" />
              ) : <ImageUp className="size-6 text-muted-foreground" aria-hidden />}
            </div>
            <div className="flex flex-wrap gap-1">
              <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
                <Upload className="size-4" aria-hidden />{has[img.name] ? "Заменить" : "Загрузить"}
                <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`${img.label}: файл`} disabled={pending}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const fd = new FormData();
                    fd.set("file", f);
                    start(async () => { const r = await uploadBranding(img.name, fd); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); setBust((b) => b + 1); router.refresh(); });
                  }} />
              </label>
              {has[img.name] ? <Button variant="ghost" size="sm" onClick={() => start(async () => { await removeBranding(img.name); router.refresh(); })}>Убрать</Button> : null}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

type Billing = { prefixes: { quote: string; invoice: string; act: string; contract: string }; dueDays: number; quoteValidDays: number; overdueRemindDays: number; invoiceNote: string };

export function BillingForm({ initial }: { initial: Billing }) {
  const [state, action, pending] = useSave(saveBillingSettings);
  const e = state?.fieldErrors ?? {};
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FileText className="size-5" />Нумерация и сроки</CardTitle>
        <CardDescription>Номера идут подряд в пределах года отдельно для каждого типа документа</CardDescription>
      </CardHeader>
      <form onSubmit={action}>
        <CardContent>
          <FieldGroup className="grid gap-4 sm:grid-cols-4">
            <TextField name="invoice" label="Префикс счёта" defaultValue={initial.prefixes.invoice} placeholder="без префикса" error={e.invoice} />
            <TextField name="quote" label="Префикс КП" defaultValue={initial.prefixes.quote} error={e.quote} />
            <TextField name="act" label="Префикс акта" defaultValue={initial.prefixes.act} error={e.act} />
            <TextField name="contract" label="Префикс договора" defaultValue={initial.prefixes.contract} error={e.contract} />
            <TextField name="dueDays" label="Срок оплаты счёта, дней" type="number" defaultValue={String(initial.dueDays)} error={e.dueDays} />
            <TextField name="quoteValidDays" label="КП действует, дней" type="number" defaultValue={String(initial.quoteValidDays)} error={e.quoteValidDays} />
            <TextField className="sm:col-span-2" name="overdueRemindDays" label="Напоминать о просрочке каждые, дней" type="number" defaultValue={String(initial.overdueRemindDays)} error={e.overdueRemindDays} />
            <TextField className="sm:col-span-4" multiline name="invoiceNote" label="Текст внизу счёта" defaultValue={initial.invoiceNote} error={e.invoiceNote} />
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
        </CardFooter>
      </form>
    </Card>
  );
}

const FIELDS = [
  "{{номер}}", "{{дата}}", "{{дата_текстом}}", "{{срок_оплаты}}", "{{действует_до}}", "{{поставщик.название}}", "{{поставщик.полное_название}}", "{{поставщик.инн}}",
  "{{поставщик.кпп}}", "{{поставщик.огрн}}", "{{поставщик.адрес}}", "{{поставщик.банк}}", "{{поставщик.бик}}", "{{поставщик.счет}}", "{{поставщик.корсчет}}",
  "{{поставщик.директор}}", "{{поставщик.должность_директора}}", "{{поставщик.бухгалтер}}", "{{поставщик.телефон}}", "{{поставщик.email}}",
  "{{клиент.название}}", "{{клиент.полное_название}}", "{{клиент.инн}}", "{{клиент.кпп}}", "{{клиент.огрн}}", "{{клиент.адрес}}", "{{клиент.директор}}",
  "{{клиент.должность_директора}}", "{{контакт.имя}}", "{{сделка}}", "{{основание}}", "{{итого}}", "{{ндс_строка}}", "{{всего}}", "{{сумма_прописью}}",
  "{{количество_позиций}}", "{{примечание}}",
];

export function TemplatesCard({ custom }: { custom: Partial<Record<"quote" | "invoice" | "act" | "contract", string>> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><FileText className="size-5" />Шаблоны документов</CardTitle>
        <CardDescription>
          Скачайте встроенный шаблон, поправьте его в Word (тексты, оформление, свои пункты договора) и загрузите обратно. Поля в двойных фигурных скобках Рюрик
          заменит данными; строку таблицы с позициями повторяет пара <code className="text-xs">{"{{#позиции}}"} … {"{{/позиции}}"}</code>.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {(Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[]).map((k) => (
          <div key={k} className="flex flex-wrap items-center gap-2 rounded-lg border p-2.5" data-testid={`template-${k}`}>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{KIND_LABELS[k]}</div>
              <div className="text-xs text-muted-foreground">{custom[k] ? `Свой шаблон: ${custom[k]}` : "Встроенный шаблон"}</div>
            </div>
            <Button asChild variant="ghost" size="sm"><a href={`/api/billing/template/${k}${custom[k] ? "" : "?default=1"}`}><Download />Скачать</a></Button>
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border px-2.5 py-1 text-sm hover:bg-muted focus-within:ring-2 focus-within:ring-ring">
              <Upload className="size-4" aria-hidden />Загрузить свой
              <input type="file" accept=".docx" className="sr-only" aria-label={`${KIND_LABELS[k]}: свой шаблон`} disabled={pending}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  const fd = new FormData();
                  fd.set("file", f);
                  start(async () => { const r = await uploadTemplate(k, fd); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
                }} />
            </label>
            {custom[k] ? <Button variant="ghost" size="sm" onClick={() => start(async () => { await resetTemplate(k); router.refresh(); })}><RotateCcw />Встроенный</Button> : null}
          </div>
        ))}
        <Field>
          <FieldLabel>Доступные поля</FieldLabel>
          <FieldDescription className="flex flex-wrap gap-1">
            {FIELDS.map((f) => <code key={f} className="rounded bg-muted px-1.5 py-0.5 text-xs">{f}</code>)}
          </FieldDescription>
          <FieldDescription>
            В таблице позиций: <code className="text-xs">{"{{№}} {{наименование}} {{кол_во}} {{ед}} {{цена}} {{сумма}} {{ндс}}"}</code>. Картинки с замещающим текстом
            logo, stamp, sign и qr заменяются логотипом, печатью, подписью и QR-кодом для оплаты.
          </FieldDescription>
        </Field>
      </CardContent>
    </Card>
  );
}
