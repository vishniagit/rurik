import type { Metadata } from "next";
import { asc } from "drizzle-orm";
import { db } from "@/db";
import { customField } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { vatToValue, type VatRate } from "@/lib/billing/calc";
import { getSetting } from "@/lib/settings/store";
import { companyVat, consultationTypes } from "@/server/consulting/service";
import { dictionary } from "@/server/crm";
import { CrmSettingsView } from "./view";

export const metadata: Metadata = { title: "Настройки CRM" };

export default async function CrmSettingsPage() {
  await requireRole("admin");
  const [types, fields, reasons, crm] = await Promise.all([
    consultationTypes(false), db.select().from(customField).orderBy(asc(customField.position)), dictionary("deal_loss_reason"), getSetting("crm"),
  ]);
  return (
    <CrmSettingsView
      defaultVat={vatToValue(await companyVat())}
      types={types.map((t) => ({ id: t.id, name: t.name, durationMin: t.durationMin, price: t.price, vat: vatToValue(t.vatRate as VatRate), active: t.active }))}
      fields={fields.map((f) => ({ id: f.id, entity: f.entity, label: f.label, type: f.type, options: f.options, required: f.required, active: f.active }))}
      reasons={reasons.map((r) => ({ id: r.id, value: r.value }))}
      settings={{ noShowBillable: crm.value.noShowBillable, askLossReason: crm.value.askLossReason, servicesOnly: crm.value.servicesOnly, lowPackageHours: crm.value.lowPackageMinutes / 60, defaultFormat: crm.value.defaultFormat }}
    />
  );
}
