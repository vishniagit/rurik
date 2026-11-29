"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FieldGroup, Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { ClientPicker } from "@/components/crm/client-picker";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import { FORMAT_LABELS } from "@/lib/consulting/labels";
import { saveConsultation } from "@/server/consulting/actions";

export type ConsultingOptions = {
  types: { id: string; name: string; durationMin: number; price: string }[];
  users: { id: string; name: string }[];
  meId: string; defaultFormat: string;
};
export type ConsultationInitial = {
  id: string; clientId: string; typeId: string | null; consultantId: string | null; date: string; time: string; durationMin: number;
  format: string; location: string | null; topic: string; price: string; billable: boolean; dealId: string | null;
};

const sel = "h-9 w-full rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());

export function ConsultationDialog({ open, onOpenChange, options, initial, clientId, clients }: {
  open: boolean; onOpenChange: (o: boolean) => void; options: ConsultingOptions; initial?: ConsultationInitial | null;
  clientId?: string | null; clients?: { id: string; name: string }[];
}) {
  const router = useRouter();
  const first = options.types[0];
  const [typeId, setTypeId] = useState(initial ? initial.typeId ?? "none" : first?.id ?? "none");
  const [duration, setDuration] = useState(String(initial?.durationMin ?? first?.durationMin ?? 60));
  const [price, setPrice] = useState(initial?.price ?? first?.price ?? "0");
  const fixedClient = initial?.clientId ?? clientId ?? null;
  return (
    <FormDialog
      wide open={open} onOpenChange={onOpenChange} title={initial ? "Изменить консультацию" : "Записать на консультацию"}
      submitLabel={initial ? "Сохранить" : "Записать"} onSubmit={(fd) => saveConsultation(initial?.id ?? null, fd)} onDone={() => router.refresh()}
    >
      {(e) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          {fixedClient ? <input type="hidden" name="clientId" value={fixedClient} /> : <div className="sm:col-span-2"><ClientPicker options={clients ?? []} error={e.clientId} /></div>}
          <input type="hidden" name="dealId" value={initial?.dealId ?? ""} />
          <Field>
            <FieldLabel htmlFor="cs-type">Тип консультации</FieldLabel>
            <select id="cs-type" name="typeId" className={sel} value={typeId} onChange={(ev) => {
              setTypeId(ev.target.value);
              const t = options.types.find((x) => x.id === ev.target.value);
              if (t) { setDuration(String(t.durationMin)); setPrice(t.price); }
            }}>
              <option value="none">Без типа</option>
              {options.types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="cs-who">Консультант</FieldLabel>
            <select id="cs-who" name="consultantId" className={sel} defaultValue={initial?.consultantId ?? options.meId}>
              {options.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
          <TextField className="sm:col-span-2" name="topic" label="Тема" defaultValue={initial?.topic ?? ""} placeholder="О чём консультация (можно оставить пустым — подставится тип)" error={e.topic} />
          <TextField name="date" label="Дата" type="date" defaultValue={initial?.date ?? today()} error={e.date} required />
          <TextField name="time" label="Время" type="time" defaultValue={initial?.time ?? "10:00"} error={e.time} required />
          <TextField name="durationMin" label="Длительность, мин" type="number" value={duration} onChange={(ev) => setDuration(ev.target.value)} error={e.durationMin} />
          <TextField name="price" label="Стоимость, ₽" inputMode="decimal" value={price} onChange={(ev) => setPrice(ev.target.value)} error={e.price} />
          <Field>
            <FieldLabel htmlFor="cs-format">Формат</FieldLabel>
            <select id="cs-format" name="format" className={sel} defaultValue={initial?.format ?? options.defaultFormat}>
              {Object.entries(FORMAT_LABELS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </Field>
          <TextField name="location" label="Ссылка или адрес" defaultValue={initial?.location ?? ""} error={e.location} />
          <Field orientation="horizontal" className="sm:col-span-2">
            <Switch id="cs-bill" name="billable" defaultChecked={initial?.billable ?? true} />
            <FieldLabel htmlFor="cs-bill">Платная (спишется из абонемента или попадёт в счёт)</FieldLabel>
          </Field>
        </FieldGroup>
      )}
    </FormDialog>
  );
}

export function BookButton({ options, clientId, clients, label = "Записать", variant = "default", size = "default" }: {
  options: ConsultingOptions; clientId?: string; clients?: { id: string; name: string }[]; label?: string; variant?: "default" | "outline" | "ghost"; size?: "default" | "sm";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant={variant} size={size} onClick={() => setOpen(true)}>{label}</Button>
      {open ? <ConsultationDialog open={open} onOpenChange={setOpen} options={options} clientId={clientId} clients={clients} /> : null}
    </>
  );
}
