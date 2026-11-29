"use client";

import { useTransition } from "react";
import { Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { lookupInn } from "@/server/dadata-actions";

/** «Заполнить по ИНН»: fills the surrounding form's empty fields (name, legal name, КПП, ОГРН, address) from DaData. */
export function InnLookupButton() {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button" variant="outline" size="sm" className="w-fit" disabled={pending}
      onClick={(e) => {
        const form = (e.currentTarget as HTMLElement).closest("form");
        const inn = (form?.elements.namedItem("inn") as HTMLInputElement | null)?.value ?? "";
        start(async () => {
          const r = await lookupInn(inn);
          if (!r.ok || !r.data || !form) { toast.error(r.error ?? "Не найдено"); return; }
          const p = r.data;
          const set = (name: string, value: string | null, force = false) => {
            const el = form.elements.namedItem(name) as HTMLInputElement | null;
            if (el && value && (force || !el.value.trim())) el.value = value;
          };
          set("name", p.name);
          set("legalName", p.legalName, true);
          set("kpp", p.kpp, true);
          set("ogrn", p.ogrn, true);
          set("address", p.address);
          if (!p.active) toast.warning(`${p.name}: ${p.statusLabel.toLowerCase()}${p.liquidatedAt ? ` (${p.liquidatedAt})` : ""}`);
          else toast.success(`Заполнено: ${p.name}`);
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Search />}Заполнить по ИНН
    </Button>
  );
}
