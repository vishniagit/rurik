"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ClientPicker } from "@/components/crm/client-picker";
import { KIND_LABELS, type VatRate } from "@/lib/billing/calc";
import { createBillingDoc } from "@/server/billing/actions";
import { LinesEditor, newLine, toPayload, type EditLine, type ProductOption } from "./lines-editor";

export type Kind = "quote" | "invoice" | "act" | "contract";
export type InitLine = { name: string; unit: string; qty: number; price: number; discountPct: number; vatRate: VatRate; productId?: string | null };

const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());

export function IssueDialog({ open, onOpenChange, kind: initialKind, clientId, dealId, basedOnId, clients, products, initialLines, defaultVat, title }: {
  open: boolean; onOpenChange: (o: boolean) => void; kind: Kind; clientId?: string | null; dealId?: string | null; basedOnId?: string | null;
  clients?: { id: string; name: string }[]; products: ProductOption[]; initialLines: InitLine[]; defaultVat: VatRate; title?: string;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(initialKind);
  const [client, setClient] = useState(clientId ?? "");
  const [lines, setLines] = useState<EditLine[]>(() =>
    initialLines.length
      ? initialLines.map((l) => ({ key: crypto.randomUUID(), productId: l.productId ?? null, name: l.name, unit: l.unit, qty: String(l.qty), price: String(l.price), discountPct: String(l.discountPct), vatRate: l.vatRate }))
      : [newLine(defaultVat)],
  );
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const submit = (form: FormData) => start(async () => {
    setError(null);
    const r = await createBillingDoc({
      kind, clientId: client, dealId: dealId ?? null, basedOnId: basedOnId ?? null,
      date: String(form.get("date")), dueDate: (form.get("dueDate") as string) || null, note: (form.get("note") as string) || null,
      lines: toPayload(lines),
    });
    if (!r.ok && !r.data) { setError(r.error ?? "Не удалось"); return; }
    if (!r.ok) toast.error(r.error);
    else toast.success(r.message ?? "Готово");
    onOpenChange(false);
    router.push(`/billing/${r.data!.id}`);
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title ?? "Новый документ"}</DialogTitle>
          <DialogDescription>PDF соберётся по шаблону с вашими реквизитами и сохранится в «Документы» клиента.</DialogDescription>
        </DialogHeader>
        <form action={submit} className="grid gap-4" id="issue-form">
          {!basedOnId ? (
            <div role="radiogroup" aria-label="Тип документа" className="flex flex-wrap gap-2">
              {(Object.keys(KIND_LABELS) as Kind[]).map((k) => (
                <Button key={k} type="button" size="sm" role="radio" aria-checked={kind === k} variant={kind === k ? "default" : "outline"} onClick={() => setKind(k)}>
                  {KIND_LABELS[k]}
                </Button>
              ))}
            </div>
          ) : null}
          {clients && !clientId ? <ClientPicker options={clients} onChange={setClient} /> : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="bd-date">Дата</FieldLabel>
              <Input id="bd-date" name="date" type="date" defaultValue={today()} required />
            </Field>
            {kind === "invoice" || kind === "quote" || kind === "contract" ? (
              <Field>
                <FieldLabel htmlFor="bd-due">{kind === "quote" ? "Действует до" : "Оплатить до"}</FieldLabel>
                <Input id="bd-due" name="dueDate" type="date" />
                <FieldDescription>Пусто — по умолчанию из настроек</FieldDescription>
              </Field>
            ) : null}
          </div>
          <LinesEditor lines={lines} onChange={setLines} products={products} defaultVat={defaultVat} />
          <Field>
            <FieldLabel htmlFor="bd-note">Примечание (необязательно)</FieldLabel>
            <Textarea id="bd-note" name="note" rows={2} />
          </Field>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </form>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button type="submit" form="issue-form" disabled={pending || !client}>{pending ? <Loader2 className="animate-spin" /> : null}Создать {KIND_LABELS[kind].toLowerCase()}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Button + dialog, for server pages. */
export function IssueButton(props: Omit<Parameters<typeof IssueDialog>[0], "open" | "onOpenChange"> & { label: string; variant?: "default" | "outline" | "ghost"; size?: "sm" | "default" }) {
  const [open, setOpen] = useState(false);
  const { label, variant = "outline", size = "sm", ...rest } = props;
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>{label}</Button>
      {open ? <IssueDialog open={open} onOpenChange={setOpen} {...rest} /> : null}
    </>
  );
}
