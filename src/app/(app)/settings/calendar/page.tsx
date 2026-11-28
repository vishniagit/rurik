import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { CalendarSettingsForm } from "./form";

export const metadata: Metadata = { title: "Настройки календаря" };

export default async function CalendarSettingsPage() {
  await requireRole("admin");
  return <CalendarSettingsForm settings={(await getSetting("calendar")).value} />;
}
