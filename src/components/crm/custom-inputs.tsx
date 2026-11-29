"use client";

import { useEffect, useState } from "react";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { customFormData } from "@/server/custom-field-actions";

type Data = Awaited<ReturnType<typeof customFormData>>;
const sel = "h-9 w-full rounded-md border bg-transparent px-2 text-sm dark:bg-input/30";

/** The admin-defined fields inside a client or deal form. */
export function CustomInputs({ entity, id, errors }: { entity: "client" | "deal"; id: string | null; errors: Record<string, string> }) {
  const [data, setData] = useState<Data | null>(null);
  useEffect(() => {
    void customFormData(entity, id).then(setData).catch(() => undefined);
  }, [entity, id]);
  return (
    <>
      {data?.fields.map((f) => {
        const name = `cf_${f.id}`;
        const value = data.values[f.id] ?? "";
        return (
          <Field key={f.id} orientation={f.type === "checkbox" ? "horizontal" : "vertical"}>
            {f.type === "checkbox" ? (
              <>
                <input type="hidden" name={name} value="0" />
                <input id={name} type="checkbox" name={name} value="1" defaultChecked={value === "1"} className="size-4 accent-[var(--primary)]" />
                <FieldLabel htmlFor={name}>{f.label}</FieldLabel>
              </>
            ) : (
              <>
                <FieldLabel htmlFor={name}>{f.label}{f.required ? " *" : ""}</FieldLabel>
                {f.type === "select" ? (
                  <select id={name} name={name} defaultValue={value || "none"} className={sel}>
                    <option value="none">—</option>
                    {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <Input id={name} name={name} type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} defaultValue={value} aria-invalid={!!errors[name]} />
                )}
              </>
            )}
            {errors[name] ? <FieldError>{errors[name]}</FieldError> : null}
          </Field>
        );
      })}
    </>
  );
}
