"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Loader2, Package, Receipt, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import { billClientConsultations, cancelPackage, savePackage } from "@/server/consulting/actions";

export function BillButton({ clientId, label = "Выставить счёт", size = "sm" }: { clientId: string; label?: string; size?: "sm" | "default" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button size={size} variant="outline" disabled={pending} onClick={() => start(async () => {
      const r = await billClientConsultations(clientId);
      if (!r.ok) return void toast.error(r.error);
      toast.success(r.message ?? "");
      router.push(`/billing/${r.data!.invoiceId}`);
    })}>
      {pending ? <Loader2 className="animate-spin" /> : <Receipt />}{label}
    </Button>
  );
}

export function PackageButton({ clientId }: { clientId: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}><Package />Абонемент</Button>
      <FormDialog open={open} onOpenChange={setOpen} title="Новый абонемент" description="Оплаченный пакет часов: проведённые консультации списываются из него сами."
        submitLabel="Добавить" onSubmit={savePackage} onDone={() => router.refresh()}>
        {(e) => (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <input type="hidden" name="clientId" value={clientId} />
            <TextField className="sm:col-span-2" name="title" label="Название" defaultValue="Абонемент на консультации" error={e.title} required />
            <TextField name="hours" label="Часов" inputMode="decimal" defaultValue="10" error={e.hours} required />
            <TextField name="price" label="Стоимость, ₽" inputMode="decimal" defaultValue="0" error={e.price} />
            <TextField name="validUntil" label="Действует до (необязательно)" type="date" error={e.validUntil} />
            <Field orientation="horizontal" className="sm:col-span-2"><Switch id="pk-inv" name="invoice" defaultChecked /><FieldLabel htmlFor="pk-inv">Сразу выставить счёт</FieldLabel></Field>
          </FieldGroup>
        )}
      </FormDialog>
    </>
  );
}

export function CancelPackageButton({ id, title }: { id: string; title: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="ghost" size="icon-xs" aria-label={`Отменить «${title}»`} disabled={pending}
      onClick={() => { if (confirm(`Отменить абонемент «${title}»?`)) start(async () => { const r = await cancelPackage(id); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); }); }}>
      <X />
    </Button>
  );
}
