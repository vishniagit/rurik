"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { findSimilarClients } from "@/server/duplicates";

/** Inside the client form: warns about likely duplicates as the user leaves the name, ИНН, phone or email field. */
export function DuplicateHint({ exceptId }: { exceptId: string | null }) {
  const ref = useRef<HTMLDivElement>(null);
  const [found, setFound] = useState<{ id: string; name: string; why: string }[]>([]);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const check = (e: Event) => {
      const field = (e.target as HTMLInputElement).name;
      if (!["name", "inn", "phone", "email"].includes(field)) return;
      const v = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? "";
      void findSimilarClients({ name: v("name"), inn: v("inn"), phone: v("phone"), email: v("email"), exceptId }).then(setFound).catch(() => undefined);
    };
    form.addEventListener("focusout", check);
    return () => form.removeEventListener("focusout", check);
  }, [exceptId]);
  return (
    <div ref={ref} className="sm:col-span-2" aria-live="polite">
      {found.length ? (
        <div className="flex gap-2 rounded-lg border border-warning/40 bg-warning/10 p-2.5 text-sm" data-testid="duplicate-hint">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            Возможно, такой клиент уже есть:
            {found.map((c) => (
              <div key={c.id}><Link href={`/clients/${c.id}`} target="_blank" className="font-medium underline">{c.name}</Link> — {c.why}</div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
