"use client";

import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/field";
import { saveDeal } from "@/server/crm-actions";
import { FormDialog } from "./form-dialog";
import { CustomInputs } from "./custom-inputs";
import { SelectField, TextField } from "./fields";
import { ClientPicker, type Option } from "./client-picker";
import { StageDot } from "./badges";

export type DealInitial = {
  id: string; title: string; clientId: string; stageId: string; amount: string | null; expectedCloseDate: string | null; ownerId: string | null; description: string | null;
};

export function DealFormDialog({ open, onOpenChange, initial, clients, stages, users, defaultClientId, defaultStageId }: {
  open: boolean; onOpenChange: (o: boolean) => void; initial?: DealInitial | null; clients: Option[];
  stages: { id: string; name: string; color: string }[]; users: Option[]; defaultClientId?: string; defaultStageId?: string;
}) {
  const router = useRouter();
  return (
    <FormDialog
      open={open} onOpenChange={onOpenChange} title={initial ? "Изменить сделку" : "Новая сделка"} submitLabel={initial ? "Сохранить" : "Создать"}
      onSubmit={(fd) => saveDeal(initial?.id ?? null, fd)} onDone={() => router.refresh()}
    >
      {(e) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <TextField className="sm:col-span-2" name="title" label="Название" defaultValue={initial?.title} error={e.title} required autoFocus />
          <div className="sm:col-span-2"><ClientPicker options={clients} defaultValue={initial?.clientId ?? defaultClientId} error={e.clientId} /></div>
          <SelectField name="stageId" label="Этап" defaultValue={initial?.stageId ?? defaultStageId ?? stages[0]?.id} error={e.stageId}
            options={stages.map((s) => ({ value: s.id, label: <span className="flex items-center gap-2"><StageDot color={s.color} />{s.name}</span> }))} />
          <TextField name="amount" label="Сумма, ₽" inputMode="decimal" defaultValue={initial?.amount ? String(Number(initial.amount)) : ""} error={e.amount} />
          <TextField name="expectedCloseDate" label="Ожидаемая дата закрытия" type="date" defaultValue={initial?.expectedCloseDate ?? ""} error={e.expectedCloseDate} />
          <SelectField name="ownerId" label="Ответственный" defaultValue={initial?.ownerId ?? "none"}
            options={[{ value: "none", label: "Я" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
          <CustomInputs entity="deal" id={initial?.id ?? null} errors={e} />
          <TextField className="sm:col-span-2" multiline name="description" label="Описание" defaultValue={initial?.description ?? ""} error={e.description} />
        </FieldGroup>
      )}
    </FormDialog>
  );
}
