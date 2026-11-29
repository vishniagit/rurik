import type { Metadata } from "next";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { BACKUP_DIR, listBackups } from "@/server/system/backup";
import { BackupsView } from "./view";
import { OffsiteCard } from "./offsite";

export const metadata: Metadata = { title: "Резервные копии" };

export default async function BackupsPage() {
  await requireRole("admin");
  const [cfg, list, off] = await Promise.all([getSetting("backup"), listBackups(), getSetting("offsite")]);
  return (
    <div className="grid gap-4">
      <BackupsView settings={cfg.value} backups={list} dir={BACKUP_DIR} />
      <OffsiteCard initial={off.value} hasPassword={!!off.secret.resticPassword} hasS3Keys={!!(off.secret.s3AccessKey && off.secret.s3SecretKey)} />
    </div>
  );
}
