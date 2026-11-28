"use client";

import { useRouter } from "next/navigation";
import { Input } from "@/components/ui/input";

export function AuditFilter({ q }: { q: string }) {
  const router = useRouter();
  return <Input defaultValue={q} placeholder="Фильтр по действию: delete, settings, export…" aria-label="Фильтр журнала" className="max-w-sm"
    onKeyDown={(e) => { if (e.key === "Enter") router.replace(`/settings/audit?q=${encodeURIComponent(e.currentTarget.value)}`); }} />;
}
