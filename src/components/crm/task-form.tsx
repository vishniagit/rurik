"use client";

import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/field";
import { PRIORITIES } from "@/lib/crm/constants";
import { toDateInput, toTimeInput } from "@/lib/format";
import { saveTask } from "@/server/crm-actions";
import { FormDialog } from "./form-dialog";
import { SelectField, TextField } from "./fields";
import { ClientPicker, type Option } from "./client-picker";

export type TaskInitial = {
  id: string; title: string; description: string | null; dueAt: string | null; dueHasTime: boolean;
  priority: "low" | "normal" | "high"; assigneeId: string | null; clientId: string | null; dealId: string | null;
  recurrence?: "daily" | "weekdays" | "weekly" | "monthly" | null;
  /** «Личная»: only its owner sees it; it stays theirs (set in the leader app). */
  isPrivate?: boolean;
};

export function TaskFormDialog({ open, onOpenChange, initial, clients, users, defaultClientId, defaultDealId }: {
  open: boolean; onOpenChange: (o: boolean) => void; initial?: TaskInitial | null; clients: Option[]; users: Option[];
  defaultClientId?: string; defaultDealId?: string;
}) {
  const router = useRouter();
  return (
    <FormDialog
      open={open} onOpenChange={onOpenChange} title={initial ? "Изменить задачу" : "Новая задача"} submitLabel={initial ? "Сохранить" : "Создать"}
      onSubmit={(fd) => saveTask(initial?.id ?? null, fd)} onDone={() => router.refresh()}
    >
      {(e) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <TextField className="sm:col-span-2" name="title" label="Что сделать" defaultValue={initial?.title} error={e.title} required autoFocus />
          <TextField name="dueDate" label="Срок" type="date" defaultValue={toDateInput(initial?.dueAt)} error={e.dueDate} />
          <TextField name="dueTime" label="Время (необязательно)" type="time" defaultValue={initial?.dueHasTime ? toTimeInput(initial?.dueAt) : ""} error={e.dueTime} />
          <SelectField name="priority" label="Приоритет" defaultValue={initial?.priority ?? "normal"}
            options={Object.entries(PRIORITIES).map(([v, p]) => ({ value: v, label: p.label }))} />
          <SelectField name="recurrence" label="Повторять" defaultValue={initial?.recurrence ?? "none"}
            options={[["none", "Не повторять"], ["daily", "Каждый день"], ["weekdays", "По будням"], ["weekly", "Каждую неделю"], ["monthly", "Каждый месяц"]].map(([v, l]) => ({ value: v, label: l }))} />
          {initial?.isPrivate ? (
            <p className="self-end pb-2 text-sm text-muted-foreground">Личная задача — видите только вы</p>
          ) : (
            <SelectField name="assigneeId" label="Исполнитель" defaultValue={initial?.assigneeId ?? "none"}
              options={[{ value: "none", label: "Я" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
          )}
          <div className="sm:col-span-2"><ClientPicker optional options={clients} defaultValue={initial?.clientId ?? defaultClientId} /></div>
          <input type="hidden" name="dealId" value={initial?.dealId ?? defaultDealId ?? ""} />
          <TextField className="sm:col-span-2" multiline name="description" label="Подробности" defaultValue={initial?.description ?? ""} error={e.description} />
        </FieldGroup>
      )}
    </FormDialog>
  );
}
