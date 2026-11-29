import type { Metadata } from "next";
import { statfs } from "node:fs/promises";
import { requireRole } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { activeUsers } from "@/server/crm";
import { storageStats } from "@/server/documents/queries";
import { usageByUser } from "@/server/documents/quota";
import { filesDir, storageAvailable } from "@/server/documents/storage";
import { DocumentSettingsForm } from "./form";
import { FilingSettings, LimitSettings, StorageCard } from "./storage";

export const metadata: Metadata = { title: "Хранилище и документы" };

export default async function DocumentSettingsPage() {
  await requireRole("admin");
  const dir = filesDir();
  const [{ value }, stats, fs, users, usage, move] = await Promise.all([
    getSetting("documents"), storageStats(), statfs(dir).catch(() => null), activeUsers(), usageByUser(), getSetting("storageMove"),
  ]);
  return (
    <div className="grid gap-4">
      <StorageCard
        stats={{ ...stats, dir, online: storageAvailable(), free: fs ? Number(fs.bavail) * Number(fs.bsize) : null, total: fs ? Number(fs.blocks) * Number(fs.bsize) : null }}
        move={move.value}
      />
      <FilingSettings settings={{ autoLink: value.autoLink, summaries: value.summaries, autoLinkConfidence: value.autoLinkConfidence, categories: value.categories }} />
      <LimitSettings
        settings={{ userQuotaMb: value.userQuotaMb, totalQuotaGb: value.totalQuotaGb, trashDays: value.trashDays, quotas: value.quotas }}
        users={users.map((u) => ({ ...u, used: usage.get(u.id) ?? 0 }))}
      />
      <DocumentSettingsForm settings={{ maxUploadMb: value.maxUploadMb, ocrEnabled: value.ocrEnabled, ocrLangs: value.ocrLangs }} />
    </div>
  );
}
