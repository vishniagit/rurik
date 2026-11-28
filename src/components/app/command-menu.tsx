"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { LogOut, Monitor, Moon, Search, Sun } from "lucide-react";
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ALL_NAV } from "@/config/nav";
import { useSignOut } from "./user-menu";

export function CommandMenu() {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { setTheme } = useTheme();
  const signOut = useSignOut();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        className="h-9 w-full min-w-0 max-w-sm shrink justify-start gap-2 rounded-lg bg-muted/40 px-2.5 font-normal text-muted-foreground shadow-none sm:h-8 sm:w-64"
        title="Поиск и команды"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Поиск…</span>
        <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Поиск и команды" description="Перейти в раздел или выполнить действие">
        <Command>
        <CommandInput placeholder="Раздел, действие…" />
        <CommandList>
          <CommandEmpty>Ничего не найдено.</CommandEmpty>
          <CommandGroup heading="Разделы">
            {ALL_NAV.map((item) => (
              <CommandItem
                key={item.href}
                value={[item.title, ...(item.keywords ?? [])].join(" ")}
                onSelect={() => run(() => router.push(item.href))}
              >
                <item.icon />
                {item.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Тема">
            <CommandItem value="светлая тема light" onSelect={() => run(() => setTheme("light"))}><Sun />Светлая тема</CommandItem>
            <CommandItem value="тёмная темная тема dark" onSelect={() => run(() => setTheme("dark"))}><Moon />Тёмная тема</CommandItem>
            <CommandItem value="системная тема как в системе" onSelect={() => run(() => setTheme("system"))}><Monitor />Как в системе</CommandItem>
          </CommandGroup>
          <CommandSeparator />
          <CommandGroup heading="Аккаунт">
            <CommandItem value="выйти выход logout" onSelect={() => run(signOut)}><LogOut />Выйти</CommandItem>
          </CommandGroup>
        </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
