import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { adminsWithoutChannel, alertsOverview } from "@/server/system/alerts";
import { AlertsView } from "./view";

export const metadata: Metadata = { title: "Оповещения" };

export default async function AlertsPage() {
  await requireRole("admin");
  const [cfg, overview, missing] = await Promise.all([getSetting("alerts"), alertsOverview().catch(() => ({ last: null, log: [] })), adminsWithoutChannel()]);
  return <AlertsView settings={cfg.value} overview={overview} adminsWithoutTelegram={missing.map((m) => m.name)} />;
}
