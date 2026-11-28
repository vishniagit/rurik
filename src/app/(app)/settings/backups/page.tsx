import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { BACKUP_DIR, listBackups } from "@/server/system/backup";
import { BackupsView } from "./view";

export const metadata: Metadata = { title: "Резервные копии" };

export default async function BackupsPage() {
  await requireRole("admin");
  const [cfg, list] = await Promise.all([getSetting("backup"), listBackups()]);
  return <BackupsView settings={cfg.value} backups={list} dir={BACKUP_DIR} />;
}
