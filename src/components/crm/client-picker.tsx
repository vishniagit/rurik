"use client";

import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export type Option = { id: string; name: string };

export function ClientPicker({ name = "clientId", label = "Клиент", options, defaultValue, error, optional, onChange }: {
  name?: string; label?: string; options: Option[]; defaultValue?: string | null; error?: string; optional?: boolean; onChange?: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(defaultValue ?? "");
  const current = options.find((o) => o.id === value);
  return (
    <Field>
      <FieldLabel htmlFor={`f-${name}`}>{label}</FieldLabel>
      <input type="hidden" name={name} value={value} />
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button id={`f-${name}`} type="button" variant="outline" role="combobox" aria-expanded={open} aria-invalid={!!error}
            className="w-full justify-between font-normal">
            <span className={cn("truncate", !current && "text-muted-foreground")}>{current?.name ?? (optional ? "Без клиента" : "Выберите клиента")}</span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) p-0" align="start">
          <Command>
            <CommandInput placeholder="Найти клиента…" />
            <CommandList>
              <CommandEmpty>Не найдено</CommandEmpty>
              {optional ? (
                <CommandItem value="__none" onSelect={() => { setValue(""); onChange?.(""); setOpen(false); }}>
                  <Check className={cn(value === "" ? "opacity-100" : "opacity-0")} />Без клиента
                </CommandItem>
              ) : null}
              {options.map((o) => (
                <CommandItem key={o.id} value={`${o.name} ${o.id}`} onSelect={() => { setValue(o.id); onChange?.(o.id); setOpen(false); }}>
                  <Check className={cn(value === o.id ? "opacity-100" : "opacity-0")} />
                  <span className="truncate">{o.name}</span>
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  );
}
