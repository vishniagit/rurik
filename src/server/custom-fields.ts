import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { customField } from "@/db/schema";

export async function activeFields(entity: "client" | "deal") {
  return db.select().from(customField).where(and(eq(customField.entity, entity), eq(customField.active, true))).orderBy(asc(customField.position));
}

/**
 * Read `cf_<id>` inputs of a submitted form. Only fields present in the form change (other forms never wipe
 * values); returns the merged values and per-field errors.
 */
export async function readCustom(entity: "client" | "deal", form: FormData, current: Record<string, string> = {}) {
  const fields = await activeFields(entity);
  const values: Record<string, string> = { ...current };
  const errors: Record<string, string> = {};
  for (const f of fields) {
    const key = `cf_${f.id}`;
    if (!form.has(key)) continue;
    let v = String(form.getAll(key).at(-1) ?? "").trim().slice(0, 2000);
    if (v === "none") v = "";
    if (f.type === "checkbox") v = v === "1" || v === "on" ? "1" : "";
    if (v && f.type === "number") {
      v = v.replace(/\s/g, "").replace(",", ".");
      if (!Number.isFinite(Number(v))) errors[key] = "Нужно число";
    }
    if (v && f.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(v)) errors[key] = "Нужна дата";
    if (v && f.type === "select" && !f.options.includes(v)) errors[key] = "Выберите из списка";
    if (!v && f.required && f.type !== "checkbox") errors[key] = "Обязательное поле";
    if (v) values[f.id] = v;
    else delete values[f.id];
  }
  return { values, errors };
}

/** Label/value pairs for showing on a card (hidden and empty fields are skipped). */
export async function describeCustom(entity: "client" | "deal", values: Record<string, string>) {
  return (await activeFields(entity)).flatMap((f) => {
    const v = values[f.id];
    if (!v) return [];
    return [{ label: f.label, value: f.type === "checkbox" ? "Да" : f.type === "date" ? v.split("-").reverse().join(".") : v }];
  });
}
