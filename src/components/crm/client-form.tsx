"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FieldGroup } from "@/components/ui/field";
import { CLIENT_STATUSES, SEGMENTS, type Segment } from "@/lib/crm/constants";
import { saveClient } from "@/server/crm-actions";
import { FormDialog } from "./form-dialog";
import { SelectField, TextField } from "./fields";
import { InnLookupButton } from "./inn-lookup";
import { CustomInputs } from "./custom-inputs";
import { DuplicateHint } from "./duplicate-hint";

export type ClientInitial = {
  segment?: Segment;
  id: string; kind: "company" | "person"; name: string; legalName: string | null; inn: string | null; kpp: string | null; ogrn: string | null;
  phone: string | null; email: string | null; website: string | null; address: string | null; description: string | null;
  status: keyof typeof CLIENT_STATUSES; source: string | null; tags: string[]; emailDomains: string[]; ownerId: string | null;
};

export function ClientFormDialog({ open, onOpenChange, initial, users, sources, canLookup = false, segment, cold }: {
  segment?: Segment; cold?: boolean;
  open: boolean; onOpenChange: (o: boolean) => void; initial?: ClientInitial | null;
  users: { id: string; name: string }[]; sources: string[]; canLookup?: boolean;
}) {
  const router = useRouter();
  const [kind, setKind] = useState<"company" | "person">(initial?.kind ?? "company");
  const company = kind === "company";
  return (
    <FormDialog
      wide open={open} onOpenChange={onOpenChange}
      title={initial ? "Изменить клиента" : cold ? "Новый холодный лид" : "Новый клиент"}
      submitLabel={initial ? "Сохранить" : "Создать"}
      onSubmit={(fd) => saveClient(initial?.id ?? null, fd)}
      onDone={(r) => { if (!initial && r.data) router.push(`/clients/${r.data.id}`); else router.refresh(); }}
    >
      {(e) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <input type="hidden" name="kind" value={kind} />
          <div className="sm:col-span-2 inline-flex w-fit rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="Тип клиента">
            {(["company", "person"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
                className={kind === k ? "rounded-lg bg-background px-3 py-1.5 text-sm font-medium shadow-sm" : "rounded-lg px-3 py-1.5 text-sm text-muted-foreground"}>
                {k === "company" ? "Компания" : "Частное лицо"}
              </button>
            ))}
          </div>
          <TextField className="sm:col-span-2" name="name" label={company ? "Название" : "Имя"} defaultValue={initial?.name} error={e.name} required autoFocus />
          <SelectField name="segment" label="Группа контрагента" defaultValue={initial?.segment ?? segment ?? "unassigned"}
            options={Object.entries(SEGMENTS).map(([value,label]) => ({ value, label }))} />
          <SelectField name="status" label="Статус" defaultValue={initial?.status ?? (cold ? "cold" : "active")}
            options={Object.entries(CLIENT_STATUSES).map(([v, s]) => ({ value: v, label: s.label }))} />
          <DuplicateHint exceptId={initial?.id ?? null} />
          {company ? <TextField className="sm:col-span-2" name="legalName" label="Юридическое название" defaultValue={initial?.legalName ?? ""} placeholder="ООО «…»" error={e.legalName} /> : null}
          <div className="grid gap-2">
            <TextField name="inn" label="ИНН" defaultValue={initial?.inn ?? ""} inputMode="numeric" error={e.inn} />
            {canLookup ? <InnLookupButton /> : null}
          </div>
          {company ? <TextField name="kpp" label="КПП" defaultValue={initial?.kpp ?? ""} inputMode="numeric" error={e.kpp} /> : <div className="hidden sm:block" />}
          {company ? <TextField name="ogrn" label="ОГРН" defaultValue={initial?.ogrn ?? ""} inputMode="numeric" error={e.ogrn} /> : null}
          <TextField name="phone" label="Телефон" type="tel" defaultValue={initial?.phone ?? ""} error={e.phone} />
          <TextField name="email" label="Email" type="email" defaultValue={initial?.email ?? ""} error={e.email} />
          <TextField name="website" label="Сайт" defaultValue={initial?.website ?? ""} error={e.website} />
          <TextField className="sm:col-span-2" name="address" label="Адрес" defaultValue={initial?.address ?? ""} error={e.address} />
          <SelectField name="ownerId" label="Ответственный" defaultValue={initial?.ownerId ?? "none"}
            options={[{ value: "none", label: initial ? "Не назначен" : "Я" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
          <SelectField name="source" label="Источник" defaultValue={initial?.source ?? undefined} placeholder="Не указан"
            options={[...new Set([...sources, ...(initial?.source ? [initial.source] : [])])].map((s) => ({ value: s, label: s }))} />
          <TextField name="tags" label="Теги (через запятую)" defaultValue={initial?.tags.join(", ") ?? ""} placeholder="опт, VIP" error={e.tags} />
          <TextField className="sm:col-span-2" name="emailDomains" label="Почтовые домены клиента" defaultValue={initial?.emailDomains.join(", ") ?? ""}
            placeholder="example.ru — письма с этих адресов попадут в карточку" error={e.emailDomains} />
          <CustomInputs entity="client" id={initial?.id ?? null} errors={e} />
          <TextField className="sm:col-span-2" multiline name="description" label="Описание" defaultValue={initial?.description ?? ""} error={e.description} />
        </FieldGroup>
      )}
    </FormDialog>
  );
}
