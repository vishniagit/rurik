import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { demoState } from "@/server/content/demo";
import { ContentCard } from "./content-card";
import { ImportClients } from "./import-clients";

export const metadata: Metadata = { title: "Импорт и экспорт" };

export default async function ImportPage() {
  await requireRole("admin");
  return (
    <div className="grid gap-4">
      <ContentCard demo={await demoState()} />
      <ImportClients />
    </div>
  );
}
