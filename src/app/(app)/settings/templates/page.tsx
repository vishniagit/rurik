import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { TemplatesEditor } from "./editor";

export const metadata: Metadata = { title: "Шаблоны писем" };

export default async function TemplatesPage() {
  await requireRole("admin");
  return <TemplatesEditor initial={(await getSetting("templates")).value.items} />;
}
