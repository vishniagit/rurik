"use client";

import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export function ContactsSearch({ q }: { q: string }) {
  const router = useRouter();
  return (
    <div className="relative max-w-md">
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input defaultValue={q} placeholder="Имя, телефон, email, должность, клиент — Enter" aria-label="Поиск контактов" className="h-9 pl-8"
        onKeyDown={(e) => { if (e.key === "Enter") router.replace(`/clients/contacts?q=${encodeURIComponent(e.currentTarget.value)}`); }} />
    </div>
  );
}
