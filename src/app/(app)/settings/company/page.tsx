import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { BillingForm, BrandingCard, CompanyForm, TemplatesCard } from "./forms";

export const metadata: Metadata = { title: "Реквизиты и документы" };

export default async function CompanyPage() {
  await requireRole("admin");
  const [company, billing, dd] = await Promise.all([getSetting("company"), getSetting("billing"), getSetting("dadata")]);
  return (
    <div className="grid gap-4">
      <CompanyForm initial={company.value} canLookup={!!dd.secret.apiKey} />
      <BrandingCard has={{ logo: !!company.value.hasLogo, stamp: !!company.value.hasStamp, sign: !!company.value.hasSign }} />
      <BillingForm initial={billing.value} />
      <TemplatesCard custom={billing.value.customTemplates} />
    </div>
  );
}
