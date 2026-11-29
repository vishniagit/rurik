"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";

export function SearchBox({ defaultValue, placeholder = "Номер, клиент, ИНН" }: { defaultValue: string; placeholder?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  return (
    <form
      role="search" className="relative ml-auto w-full sm:w-64"
      onSubmit={(e) => {
        e.preventDefault();
        const q = String(new FormData(e.currentTarget).get("q") ?? "").trim();
        const p = new URLSearchParams(params);
        if (q) p.set("q", q); else p.delete("q");
        router.push(`${pathname}${p.size ? `?${p}` : ""}`);
      }}
    >
      <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input name="q" type="search" defaultValue={defaultValue} placeholder={placeholder} aria-label="Поиск" className="pl-8" />
    </form>
  );
}
