import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { ImportClients } from "./import-clients";

export const metadata: Metadata = { title: "Импорт и экспорт" };

export default async function ImportPage() {
  await requireRole("admin");
  return <ImportClients />;
}
