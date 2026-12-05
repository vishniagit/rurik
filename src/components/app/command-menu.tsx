"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { Building2, FileText, Handshake, ListChecks, LogOut, Mail, Monitor, Moon, Sun, Wallet, ListPlus, BookOpen } from "lucide-react";
import { KIND_SHORT } from "@/lib/billing/calc";
import { globalSearch, quickTask } from "@/server/crm-actions";
import { IconSearch } from "@/components/icons/ryurik-icons";
import { toast } from "sonner";
import {
  Command, CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { ALL_NAV } from "@/config/nav";
import { useSignOut } from "./user-menu";

export function CommandMenu({ hidden = [] }: { hidden?: string[] }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const { setTheme } = useTheme();
  const signOut = useSignOut();
  const [query, setQuery] = useState("");
  const [foundFor, setFoundFor] = useState("");
  const [found, setFound] = useState<Awaited<ReturnType<typeof globalSearch>>>({ clients: [], deals: [], tasks: [], docs: [], mail: [], billing: [], articles: [] });

  useEffect(() => {
    const q = query.trim();
    const t = setTimeout(async () => {
      setFound(q.length < 2 ? { clients: [], deals: [], tasks: [], docs: [], mail: [], billing: [], articles: [] } : await globalSearch(q));
      setFoundFor(q);
    }, 200);
    return () => clearTimeout(t);
  }, [query]);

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
        <IconSearch className="size-4" />
        <span className="flex-1 text-left">Поиск…</span>
        <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen} title="Поиск и команды" description="Перейти в раздел или выполнить действие">
        <Command>
        <CommandInput placeholder="Клиент, сделка, раздел, действие…" value={query} onValueChange={setQuery} />
        <CommandList>
          <CommandEmpty>Ничего не найдено.</CommandEmpty>
          {found.clients.length ? (
            <CommandGroup heading="Клиенты">
              {found.clients.map((c) => (
                <CommandItem key={c.id} value={`client ${c.id} ${query}`} onSelect={() => run(() => router.push(`/clients/${c.id}`))}>
                  <Building2 />
                  <span className="truncate">{c.name}</span>
                  {c.inn ? <span className="ml-auto text-xs text-muted-foreground tabular">{c.inn}</span> : null}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.articles.length ? (
            <CommandGroup heading="База знаний">
              {found.articles.map((a) => (
                <CommandItem key={a.id} value={`article ${a.id} ${query}`} onSelect={() => run(() => router.push(a.link))}>
                  <BookOpen />
                  <span className="truncate">{a.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.deals.length ? (
            <CommandGroup heading="Сделки">
              {found.deals.map((d) => (
                <CommandItem key={d.id} value={`deal ${d.id} ${query}`} onSelect={() => run(() => router.push(`/deals/${d.id}`))}>
                  <Handshake />
                  <span className="truncate">{d.title}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">{d.clientName}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.billing?.length ? (
            <CommandGroup heading="Финансы">
              {found.billing.map((b) => (
                <CommandItem key={b.id} value={`bill ${b.id} ${query}`} onSelect={() => run(() => router.push(`/billing/${b.id}`))}>
                  <Wallet />
                  <span className="truncate">{KIND_SHORT[b.kind]} № {b.number}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">{b.clientName}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.docs.length ? (
            <CommandGroup heading="Документы">
              {found.docs.map((d) => (
                <CommandItem key={d.id} value={`doc ${d.id} ${query}`} onSelect={() => run(() => router.push(`/documents/${d.id}`))}>
                  <FileText /><span className="truncate">{d.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.mail.length ? (
            <CommandGroup heading="Письма">
              {found.mail.map((t) => (
                <CommandItem key={t.id} value={`mail ${t.id} ${query}`} onSelect={() => run(() => router.push(`/mail/${t.id}`))}>
                  <Mail /><span className="truncate">{t.subject || "(без темы)"}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground">{t.lastFrom}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {found.tasks.length ? (
            <CommandGroup heading="Задачи">
              {found.tasks.map((t) => (
                <CommandItem key={t.id} value={`task ${t.id} ${query}`} onSelect={() => run(() => router.push(t.clientId ? `/clients/${t.clientId}` : "/tasks?view=all"))}>
                  <ListChecks />
                  <span className="truncate">{t.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          <CommandGroup heading="Разделы">
            {ALL_NAV.filter((i) => !hidden.includes(i.href)).map((item) => (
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
          {query.trim().length >= 3 && foundFor === query.trim() ? (
            <CommandGroup heading="Быстрые действия" forceMount>
              <CommandItem value="quick-task-new" forceMount onSelect={() => run(() => { void quickTask(query).then((r) => (r.ok ? toast.success(r.message ?? "Задача создана") : toast.error(r.error ?? ""))).then(() => router.refresh()); })}>
                <ListPlus />
                <span className="truncate">Создать задачу: «{query.trim()}»</span>
              </CommandItem>
            </CommandGroup>
          ) : null}
        </CommandList>
        </Command>
      </CommandDialog>
    </>
  );
}
