import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { consultingOptions } from "@/components/consulting/options";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { getConsultation } from "@/server/consulting/service";
import { ownerScope } from "@/server/scope";
import { listDocuments } from "@/server/documents/queries";
import { ConsultationView } from "./view";

export const metadata: Metadata = { title: "Консультация" };

export default async function ConsultationPage({ params }: PageProps<"/consultations/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const row = await getConsultation(id, await ownerScope(me));
  if (!row) notFound();
  const c = row.c;
  const [options, crm] = await Promise.all([consultingOptions(me.id), getSetting("crm")]);
  const msk = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow", dateStyle: "short", timeStyle: "short" }).format(c.startAt);
  const files = await listDocuments({ consultationId: c.id });
  return (
    <ConsultationView
      files={files.map((f) => ({ id: f.id, title: f.title, size: f.size }))}
      readOnly={me.role === "observer"} isAdmin={me.role === "admin"} options={options} noShowBillable={crm.value.noShowBillable}
      c={{
        id: c.id, clientId: c.clientId, typeId: c.typeId, consultantId: c.consultantId, date: msk.slice(0, 10), time: msk.slice(11, 16), durationMin: c.durationMin,
        format: c.format, location: c.location, topic: c.topic, price: c.price, billable: c.billable, dealId: c.dealId, status: c.status, summary: c.summary,
        nextSteps: c.nextSteps, startAt: c.startAt.toISOString(), billingDocId: c.billingDocId, packageId: c.packageId, packageMinutes: c.packageMinutes,
      }}
      clientName={row.clientName} consultantName={row.consultantName} invoiceNumber={row.invoiceNumber} packageTitle={row.packageTitle}
    />
  );
}
