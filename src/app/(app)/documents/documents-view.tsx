"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Check, Folder, FolderOpen, FolderPlus, Inbox as InboxIcon, Lightbulb, Loader2, Lock, MoreHorizontal, Pencil, Search, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocThumb, formatSize } from "@/components/documents/doc-icon";
import { DropZone, UploadButtons } from "@/components/documents/uploader";
import { AccessDialog } from "./access-dialog";
import { plural } from "@/lib/crm/constants";
import { TimeAgo } from "@/components/app/time-ago";
import { cn } from "@/lib/utils";
import { answerSuggestion, createFolder, deleteFolder, renameFolder } from "@/server/documents/actions";

type Doc = {
  id: string; title: string; mime: string; size: number; version: number; hasThumb: number; textStatus: string; folderId: string | null;
  clientId: string | null; clientName: string | null; source: string; createdAt: string; authorName: string | null; pages: number | null; snippet: string | null;
  summary: string | null; suggestedName: string | null; linkReason: string | null;
};
type FolderRow = {
  id: string; name: string; parentId: string | null; count: number;
  kind: "custom" | "clients" | "client" | "category"; clientId: string | null; access: "all" | "admins" | "users"; accessUserIds: string[];
};

export function DocumentsView({ docs, folders, clients, filters, suggested, users, isAdmin, canEdit, more = false }: {
  docs: Doc[]; folders: FolderRow[]; clients: { id: string; name: string }[]; filters: { q?: string; folder?: string; kind?: string; clientId?: string };
  suggested: number; users: { id: string; name: string }[]; isAdmin: boolean; canEdit: boolean; more?: boolean;
}) {
  const [accessFor, setAccessFor] = useState<FolderRow | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(filters.q ?? "");
  const [pending, start] = useTransition();
  const set = (k: string, v?: string) => {
    const p = new URLSearchParams(params.toString());
    if (!v || v === "all") p.delete(k); else p.set(k, v);
    start(() => router.replace(`${pathname}${p.size ? `?${p}` : ""}`, { scroll: false }));
  };
  useEffect(() => {
    const t = setTimeout(() => { if ((filters.q ?? "") !== q) set("q", q.trim() || undefined); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const currentFolder = folders.find((f) => f.id === filters.folder);
  const root = folders.find((f) => f.kind === "clients");
  const atRoot = !!currentFolder && currentFolder.kind === "clients" && !filters.q;
  const inClients = !!currentFolder && currentFolder.kind !== "custom";
  const clientFolder = currentFolder?.kind === "client" ? currentFolder : currentFolder?.kind === "category" ? folders.find((f) => f.id === currentFolder.parentId) : undefined;
  const subfolders = clientFolder ? folders.filter((f) => f.parentId === clientFolder.id) : [];
  const withInner = (f: FolderRow) => f.count + folders.filter((x) => x.parentId === f.id).reduce((n, x) => n + x.count, 0);
  const clientFolders = folders.filter((f) => f.kind === "client").filter((f) => !q.trim() || f.name.toLowerCase().includes(q.trim().toLowerCase()));
  const target = { folderId: currentFolder && !atRoot ? currentFolder.id : null, clientId: filters.clientId ?? null };
  const act = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => { const r = await fn(); if (!r.ok) toast.error(r.error ?? "Ошибка"); else if (r.message) toast.success(r.message); router.refresh(); });

  return (
    <div className="grid grid-cols-1 gap-5 md:grid-cols-[13rem_minmax(0,1fr)]">
      <nav aria-label="Папки" className="flex min-w-0 gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        <FolderLink active={!filters.folder} onClick={() => set("folder")} icon={FolderOpen} label="Все документы" />
        <FolderLink active={filters.folder === "none"} onClick={() => set("folder", "none")} icon={InboxIcon} label="Без папки" />
        {suggested ? <FolderLink active={filters.folder === "suggested"} onClick={() => set("folder", "suggested")} icon={Lightbulb} label="Подсказки" count={suggested} /> : null}
        {root ? <FolderLink active={inClients} onClick={() => set("folder", root.id)} icon={Users} label="Клиенты" /> : null}
        {folders.filter((f) => f.kind === "custom").map((f) => (
          <div key={f.id} className="group flex shrink-0 items-center">
            <FolderLink active={filters.folder === f.id} onClick={() => set("folder", f.id)} icon={f.access === "all" ? Folder : Lock} label={f.name} count={f.count} />
            {canEdit ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Папка ${f.name}: действия`}><MoreHorizontal /></Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onSelect={() => { const n = prompt("Новое название папки", f.name); if (n) act(() => renameFolder(f.id, n)); }}><Pencil />Переименовать</DropdownMenuItem>
                  {isAdmin ? <DropdownMenuItem onSelect={() => setAccessFor(f)}><Lock />Доступ</DropdownMenuItem> : null}
                  <DropdownMenuItem variant="destructive" onSelect={() => confirm(`Удалить папку «${f.name}»? Файлы останутся.`) && act(() => deleteFolder(f.id))}><Trash2 />Удалить</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        ))}
        {canEdit ? (
          <Button variant="ghost" size="sm" className="shrink-0 justify-start text-muted-foreground" onClick={() => { const n = prompt("Название папки"); if (n) act(() => createFolder(n)); }}>
            <FolderPlus />Новая папка
          </Button>
        ) : null}
        <Link href="/documents/trash" className="flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground md:w-full"><Trash2 className="size-4" />Корзина</Link>
      </nav>

      <DropZone target={target} className="flex min-w-0 flex-col gap-4">
        {inClients && root ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <nav aria-label="Путь" className="flex flex-wrap items-center gap-1.5">
              <button type="button" className="text-primary hover:underline" onClick={() => set("folder", root.id)}>Клиенты</button>
              {clientFolder ? <><span aria-hidden>/</span><button type="button" className="text-primary hover:underline" onClick={() => set("folder", clientFolder.id)}>{clientFolder.name}</button></> : null}
              {currentFolder?.kind === "category" ? <><span aria-hidden>/</span><span className="font-medium">{currentFolder.name}</span></> : null}
            </nav>
            {clientFolder?.clientId ? <Link href={`/clients/${clientFolder.clientId}`} className="ml-auto text-primary hover:underline">Карточка клиента →</Link> : null}
            {isAdmin && currentFolder ? <Button variant="ghost" size="sm" onClick={() => setAccessFor(currentFolder)}><Lock />Доступ{currentFolder.access === "all" ? "" : ": ограничен"}</Button> : null}
          </div>
        ) : null}
        {clientFolder && subfolders.length ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Подпапки">
            {subfolders.map((f) => (
              <Button key={f.id} variant={filters.folder === f.id ? "default" : "outline"} size="sm" onClick={() => set("folder", filters.folder === f.id ? clientFolder.id : f.id)}>
                {f.access === "all" ? <Folder /> : <Lock />}{f.name}<span className="tabular opacity-70">{f.count}</span>
              </Button>
            ))}
          </div>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию и тексту внутри файлов…" className="h-9 pl-8" aria-label="Поиск документов" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={filters.kind ?? "all"} onValueChange={(v) => set("kind", v)}>
              <SelectTrigger aria-label="Тип файлов" className="h-9 w-auto"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все типы</SelectItem><SelectItem value="pdf">PDF</SelectItem><SelectItem value="office">Офисные</SelectItem>
                <SelectItem value="image">Изображения</SelectItem><SelectItem value="media">Аудио и видео</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filters.clientId ?? "all"} onValueChange={(v) => set("client", v)}>
              <SelectTrigger aria-label="Клиент" className="h-9 w-auto max-w-48"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все клиенты</SelectItem>
                {clients.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <UploadButtons target={target} />
          </div>
        </div>
        {atRoot ? (
          clientFolders.length ? (
            <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {clientFolders.map((f) => (
                <li key={f.id}>
                  <button type="button" data-testid="client-folder" onClick={() => { setQ(""); set("folder", f.id); }} className="flex w-full items-center gap-3 rounded-xl border bg-card p-3 text-left hover:bg-muted/50">
                    {f.access === "all" ? <Folder className="size-6 shrink-0 text-primary" /> : <Lock className="size-6 shrink-0 text-primary" />}
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{f.name}</span>
                    <span className="text-xs text-muted-foreground tabular">{withInner(f)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Папки клиентов появятся через пару минут после добавления клиентов</p>
        ) : null}
        <p className={cn("flex items-center gap-2 text-sm text-muted-foreground", atRoot && "hidden")} aria-live="polite">
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {more ? `Показаны последние ${docs.length} документов — уточните поиск, тип или папку, чтобы найти остальные` : <>{docs.length} {plural(docs.length, "документ", "документа", "документов")}{currentFolder ? ` в папке «${currentFolder.name}»` : ""} · перетащите файлы сюда, чтобы загрузить</>}
        </p>
        {atRoot ? null : filters.folder === "suggested" && docs.length ? (
          <ul className="grid gap-2">
            {docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3" data-testid="suggestion">
                <div className="min-w-0 flex-1">
                  <Link href={`/documents/${d.id}`} className="block truncate text-sm font-medium hover:underline">{d.title}</Link>
                  <div className="text-xs text-muted-foreground">Похоже на «{d.suggestedName}»{d.linkReason ? ` — ${d.linkReason}` : ""}</div>
                </div>
                {canEdit ? (
                  <>
                    <Button size="sm" onClick={() => act(() => answerSuggestion(d.id, true))}><Check />Да, это он</Button>
                    <Button size="sm" variant="ghost" onClick={() => act(() => answerSuggestion(d.id, false))}><X />Нет</Button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
        ) : docs.length === 0 ? (
          <Empty className="border border-dashed bg-card/40 py-16">
            <EmptyHeader>
              <EmptyMedia variant="icon" className="size-12 rounded-2xl bg-accent text-accent-foreground [&_svg]:size-6"><FolderOpen /></EmptyMedia>
              <EmptyTitle className="text-base">{filters.q ? "Ничего не найдено" : "Здесь пока пусто"}</EmptyTitle>
              <EmptyDescription>{filters.q ? "Поиск идёт по названию и тексту внутри PDF, офисных файлов и сканов." : "Перетащите файлы в это окно или нажмите «Загрузить»."}</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4", pending && "opacity-70")}>
            {docs.map((d) => (
              <Link key={d.id} href={`/documents/${d.id}`} data-testid={`doc-${d.title}`}
                className="group flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
                <DocThumb id={d.id} mime={d.mime} title={d.title} hasThumb={d.hasThumb} className="aspect-[4/3] border-b" />
                <div className="grid gap-0.5 p-2.5">
                  <span className="line-clamp-2 text-sm leading-snug font-medium break-words">{d.title}</span>
                  {d.snippet ? <span className="line-clamp-2 text-xs text-muted-foreground">…{d.snippet}…</span> : null}
                  <span className="truncate text-xs text-muted-foreground">
                    {[formatSize(d.size), d.pages ? `${d.pages} стр.` : null, d.version > 1 ? `v${d.version}` : null].filter(Boolean).join(" · ")} · <TimeAgo date={d.createdAt} />
                  </span>
                  {d.clientName ? <span className="truncate text-xs text-primary">{d.clientName}</span> : null}
                  {d.textStatus === "pending" ? <span className="text-xs text-muted-foreground">распознаётся…</span> : null}
                </div>
              </Link>
            ))}
          </div>
        )}
      </DropZone>
      {accessFor ? <AccessDialog folder={accessFor} users={users} onClose={() => setAccessFor(null)} /> : null}
    </div>
  );
}

function FolderLink({ active, onClick, icon: Icon, label, count }: { active: boolean; onClick: () => void; icon: React.ElementType; label: string; count?: number }) {
  return (
    <button type="button" onClick={onClick} aria-current={active ? "page" : undefined}
      className={cn("flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm transition-colors md:w-full", active ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
      <Icon className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
      {count ? <span className="ml-auto text-xs tabular opacity-70">{count}</span> : null}
    </button>
  );
}
