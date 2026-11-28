"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Folder, FolderOpen, FolderPlus, Inbox as InboxIcon, Loader2, MoreHorizontal, Pencil, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DocThumb, formatSize } from "@/components/documents/doc-icon";
import { DropZone, UploadButtons } from "@/components/documents/uploader";
import { plural } from "@/lib/crm/constants";
import { TimeAgo } from "@/components/app/time-ago";
import { cn } from "@/lib/utils";
import { createFolder, deleteFolder, renameFolder } from "@/server/documents/actions";

type Doc = {
  id: string; title: string; mime: string; size: number; version: number; hasThumb: number; textStatus: string; folderId: string | null;
  clientId: string | null; clientName: string | null; source: string; createdAt: string; authorName: string | null; pages: number | null; snippet: string | null;
};
type FolderRow = { id: string; name: string; parentId: string | null; count: number };

export function DocumentsView({ docs, folders, clients, filters }: {
  docs: Doc[]; folders: FolderRow[]; clients: { id: string; name: string }[]; filters: { q?: string; folder?: string; kind?: string; clientId?: string };
}) {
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
  const target = { folderId: currentFolder?.id ?? null, clientId: filters.clientId ?? null };
  const act = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>) =>
    start(async () => { const r = await fn(); if (!r.ok) toast.error(r.error ?? "Ошибка"); else if (r.message) toast.success(r.message); router.refresh(); });

  return (
    <div className="grid gap-5 md:grid-cols-[13rem_1fr]">
      <nav aria-label="Папки" className="flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        <FolderLink active={!filters.folder} onClick={() => set("folder")} icon={FolderOpen} label="Все документы" />
        <FolderLink active={filters.folder === "none"} onClick={() => set("folder", "none")} icon={InboxIcon} label="Без папки" />
        {folders.map((f) => (
          <div key={f.id} className="group flex shrink-0 items-center">
            <FolderLink active={filters.folder === f.id} onClick={() => set("folder", f.id)} icon={Folder} label={f.name} count={f.count} />
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="ghost" size="icon-xs" className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Папка ${f.name}: действия`}><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuItem onSelect={() => { const n = prompt("Новое название папки", f.name); if (n) act(() => renameFolder(f.id, n)); }}><Pencil />Переименовать</DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => confirm(`Удалить папку «${f.name}»? Файлы останутся.`) && act(() => deleteFolder(f.id))}><Trash2 />Удалить</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ))}
        <Button variant="ghost" size="sm" className="shrink-0 justify-start text-muted-foreground" onClick={() => { const n = prompt("Название папки"); if (n) act(() => createFolder(n)); }}>
          <FolderPlus />Новая папка
        </Button>
      </nav>

      <DropZone target={target} className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск по названию и тексту внутри файлов…" className="h-9 pl-8" aria-label="Поиск документов" />
          </div>
          <div className="flex gap-2">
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
        <p className="flex items-center gap-2 text-sm text-muted-foreground" aria-live="polite">
          {pending ? <Loader2 className="size-3.5 animate-spin" /> : null}
          {docs.length} {plural(docs.length, "документ", "документа", "документов")}{currentFolder ? ` в папке «${currentFolder.name}»` : ""} · перетащите файлы сюда, чтобы загрузить
        </p>
        {docs.length === 0 ? (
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
