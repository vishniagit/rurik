import type { Metadata } from "next";
import { statfs } from "node:fs/promises";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { storageStats } from "@/server/documents/queries";
import { FILES_DIR } from "@/server/documents/storage";
import { DocumentSettingsForm } from "./form";

export const metadata: Metadata = { title: "Настройки документов" };

export default async function DocumentSettingsPage() {
  await requireRole("admin");
  const [{ value }, stats, fs] = await Promise.all([getSetting("documents"), storageStats(), statfs(FILES_DIR).catch(() => null)]);
  return (
    <DocumentSettingsForm
      settings={value}
      stats={{ ...stats, dir: FILES_DIR, free: fs ? Number(fs.bavail) * Number(fs.bsize) : null, total: fs ? Number(fs.blocks) * Number(fs.bsize) : null }}
    />
  );
}
