"use client";

import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useEffectEvent, useState, useSyncExternalStore, useTransition } from "react";
import { Building2, ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, FolderOpen, Inbox, Plus, Search, SlidersHorizontal, Snowflake, UserRound, Users, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ClientStatusBadge, Tag } from "@/components/crm/badges";
import { ClientFormDialog } from "@/components/crm/client-form";
import { CLIENT_STATUSES, SEGMENTS, plural, type ClientStatus, type Segment } from "@/lib/crm/constants";
import { TimeAgo } from "@/components/app/time-ago";
import { cn } from "@/lib/utils";
import { transferParties } from "@/server/crm-actions";
import { toast } from "sonner";
import { directoryLink, type directoryPage, type DirectoryCounts } from "@/lib/crm/directory";

const noSubscribe = () => () => {};

type Row = {
  segment: Segment;
  id: string; kind: "company" | "person"; name: string; inn: string | null; phone: string | null; email: string | null;
  status: ClientStatus; tags: string[]; ownerName: string | null; lastActivityAt: string | null; createdAt: string; openDeals: number; openTasks: number;
};

export function ClientsView({ rows, users, sources, tags, filters, canLookup, counts, canEdit, pagination }: {
  counts: DirectoryCounts; canEdit:boolean;
  rows: Row[]; users: { id: string; name: string }[]; sources: string[]; tags: string[]; canLookup: boolean; pagination: ReturnType<typeof directoryPage>;
  filters: { segment?: Segment; q?: string; status?: string; owner?: string; tag?: string; sort?: string };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const ready = useSyncExternalStore(noSubscribe, () => true, () => false);
  const [expanded, setExpanded] = useState(false);
  const [draft, setQ] = useState<string | null>(null);
  const q = draft ?? filters.q ?? "";
  const [creating, setCreating] = useState(false);
  const [pending, start] = useTransition();
  const [saving,save]=useTransition();
  const [selection,select]=useState<{query:string;ids:string[]}>({query:"",ids:[]});
  const query=params.toString();
  const chosen=rows.filter(r=>selection.query===query && selection.ids.includes(r.id));
  const [target,setTarget]=useState("");
  const [activate,setActivate]=useState(false);
  const choose=(ids:string[])=>{
    select({query,ids});
    if(!ids.length || !chosen.length){setTarget("");setActivate(false);}
  };
  const picker=(r:Row)=>canEdit && <input type="checkbox" className="size-4 shrink-0 cursor-pointer accent-primary"
    aria-label={"Выбрать "+r.name} disabled={!ready || saving} checked={chosen.some(c=>c.id===r.id)}
    onClick={e=>e.stopPropagation()} onChange={e=>choose(e.target.checked ? [...chosen.map(c=>c.id),r.id] : chosen.filter(c=>c.id!==r.id).map(c=>c.id))}/>;

  const { page, pages, total, offset } = pagination;
  const link = (changes: Record<string, string | undefined>) => directoryLink(pathname, query, {q:q.trim(), ...changes});
  const setParam = (key: string, value: string | undefined) => {
    const reset = (key !== "q" && value === "all") || (key === "sort" && value === "recent");
    const next = link({ [key]: reset ? undefined : value });
    choose([]);
    start(() => router.replace(next, { scroll: false }));
  };

  const search = useEffectEvent(() => {
    if (draft !== null && (filters.q ?? "") !== q.trim()) setParam("q", q.trim());
  });
  useEffect(() => {
    const t = setTimeout(() => search(), 300);
    return () => clearTimeout(t);
  }, [draft]);

  const cold = filters.status === "cold";
  const filterCount = [filters.owner !== "all" && filters.owner, filters.tag, !cold && filters.status, filters.sort !== "recent" && filters.sort].filter(Boolean).length;
  const register = "/documents/register?" + (filters.segment ? "segment=" + filters.segment + "&" : "");
  const filtered = !!(filters.q || filters.status || filters.segment || (filters.owner && filters.owner !== "all") || filters.tag);
  const resetFilters = () => {
    choose([]);
    setQ(null);
    start(() => router.replace(pathname, {scroll:false}));
  };
  const pageLinks = pages > 1 && (
    <nav aria-label="Страницы контрагентов" className="flex flex-wrap items-center gap-2 text-sm">
      {page > 2 && <Link aria-label="Первая страница" className="grid size-10 place-items-center rounded-lg border bg-card hover:bg-muted" href={link({page:"1"})} onClick={()=>choose([])}><ChevronFirst size={16}/></Link>}
      {page > 1 && <Link className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border bg-card px-2 hover:bg-muted" href={link({page:String(page - 1)})} onClick={()=>choose([])}><ChevronLeft size={16}/><span className="max-sm:sr-only">Назад</span></Link>}
      <span className="tabular-nums text-muted-foreground">{page} из {pages}</span>
      {page < pages && <Link className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-lg border bg-card px-2 hover:bg-muted" href={link({page:String(page + 1)})} onClick={()=>choose([])}><span className="max-sm:sr-only">Далее</span><ChevronRight size={16}/></Link>}
      {page < pages - 1 && <Link aria-label="Последняя страница" className="grid size-10 place-items-center rounded-lg border bg-card hover:bg-muted" href={link({page:String(pages)})} onClick={()=>choose([])}><ChevronLast size={16}/></Link>}
    </nav>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1 rounded-xl border bg-card p-1" aria-label="Группы контрагентов">
          {Object.entries({all:filters.status && !cold ? "Все группы" : "В работе", ...SEGMENTS, cold:"Холодные лиды"}).map(([value,label]) => {
            const active = (cold ? "cold" : filters.segment ?? "all") === value;
            const next = link({segment:value==="cold"||value==="all" ? undefined : value, status:value==="cold" ? "cold" : cold ? undefined : filters.status});
            return <Link key={value} href={next} onClick={()=>choose([])} aria-current={active ? "page" : undefined}
              className={cn("inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium",active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>
              {value==="cold" && <Snowflake size={15}/>}{label}
              <span className="rounded-md bg-current/10 px-1.5 py-0.5 text-xs tabular-nums">{counts[value as keyof typeof counts]}</span></Link>;
          })}
        </nav>
        {!cold && <div className="flex flex-wrap gap-4 text-sm font-medium text-primary">
          <Link className="inline-flex items-center gap-1.5" href={register+"view=inbox"}><Inbox size={16}/>Входящие</Link>
          <Link className="inline-flex items-center gap-1.5" href={register+"view=all"}><FolderOpen size={16}/>Документы и оплаты</Link>
          <Link className="inline-flex items-center gap-1.5" href={register+"view=review"}>На согласовании</Link>
          <Link className="inline-flex items-center gap-1.5" href={register+"view=overdue"}>Просрочено</Link>
        </div>}
      </div>
      {cold && <p className="text-sm text-muted-foreground">Здесь хранятся контакты до начала работы. При смене группы лиды остаются холодными. Чтобы перевести их в рабочий список с сохранением истории, отметьте «Взять в работу».</p>}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        <div className="relative min-w-0 flex-[1_1_17rem]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название, ИНН или телефон" className="h-10 pr-10 pl-8" aria-label="Поиск клиентов" />
          {q && <button type="button" className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-lg text-muted-foreground hover:text-foreground" aria-label="Очистить поиск" onClick={()=>setQ("")}><X size={16}/></button>}
        </div>
        <div className="flex w-full items-center justify-between gap-2 sm:hidden">
          <Button variant="outline" aria-expanded={expanded} aria-controls="directory-filters" onClick={()=>setExpanded(!expanded)}>
            <SlidersHorizontal/>Фильтры{filterCount ? " · "+filterCount : ""}
          </Button>
          {canEdit && <Button onClick={()=>setCreating(true)}><Plus />{cold ? "Холодный лид" : "Контрагент"}</Button>}
        </div>
        <div id="directory-filters" className={cn("min-w-0 flex-wrap items-center gap-2 sm:flex",expanded ? "flex" : "hidden")}>
          <FilterSelect label="Статус" value={filters.status ?? "all"} onChange={(v) => setParam("status", v)}
            options={[{ value: "all", label: "Рабочие статусы" }, ...Object.entries(CLIENT_STATUSES).map(([v, s]) => ({ value: v, label: s.label }))]} />
          <FilterSelect label="Ответственный" value={filters.owner ?? "all"} onChange={(v) => setParam("owner", v)}
            options={[{ value: "all", label: "Все ответственные" }, { value: "me", label: "Мои" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
          {tags.length ? (
            <FilterSelect label="Тег" value={filters.tag ?? "all"} onChange={(v) => setParam("tag", v)}
              options={[{ value: "all", label: "Любой тег" }, ...tags.map((t) => ({ value: t, label: t }))]} />
          ) : null}
          <FilterSelect label="Сортировка" value={filters.sort ?? "recent"} onChange={(v) => setParam("sort", v)}
            options={[{ value: "recent", label: "Недавняя активность" }, { value: "name", label: "По названию" }, { value: "created", label: "Новые" }]} />
          {canEdit && <Button onClick={() => setCreating(true)} className="hidden h-9 sm:inline-flex"><Plus />{cold ? "Холодный лид" : "Контрагент"}</Button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <p className="text-muted-foreground" aria-live="polite" aria-busy={pending}>
            {pages > 1 ? `Показаны ${offset+1}–${offset+rows.length} из ${total}` : `${total} ${plural(total, "контрагент", "контрагента", "контрагентов")}`}{filtered ? " по фильтру" : ""}
          </p>
          {filtered && rows.length>0 && <Button variant="ghost" size="sm" onClick={resetFilters}><X/>Сбросить фильтры</Button>}
        </div>
        {pageLinks}
      </div>

      {canEdit && rows.length>0 && <div className={cn("flex flex-wrap items-center gap-3 text-sm",chosen.length>0 && "rounded-xl border bg-card p-3 shadow-sm")}>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" disabled={!ready || saving}
            checked={chosen.length===rows.length} onChange={e=>choose(e.target.checked?rows.map(r=>r.id):[])}/>
          Выбрать все на странице
        </label>
        {chosen.length>0 && <>
          <strong aria-live="polite">Выбрано — {chosen.length}</strong>
          <select aria-label="Новая группа" className="min-h-10 rounded-lg border bg-background px-3" value={target} disabled={saving}
            onChange={e=>{setTarget(e.target.value);if(e.target.value==="unassigned")setActivate(false);}}>
            <option value="">Выберите группу</option>
            {Object.entries(SEGMENTS).map(([v,label])=><option key={v} value={v}>{label}</option>)}
          </select>
          {cold && <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={activate} disabled={saving || target==="unassigned"}
              onChange={e=>setActivate(e.target.checked)}/>Взять в работу
          </label>}
          <Button disabled={pending||saving||!target} onClick={()=>save(async()=>{
            try{
              const result=await transferParties({rows:chosen.map(({id,segment,status})=>({id,segment,status})),destination:target,activate:cold&&activate});
              if(!result.ok){toast.error(result.error);router.refresh();return;}
              choose([]);toast.success(result.message);router.refresh();
            }catch{toast.error("Не удалось подтвердить перенос. Обновите список.");}
          })}>{saving?"Сохраняю…":"Применить"}</Button>
          <Button variant="ghost" disabled={saving} onClick={()=>choose([])}>Отменить выбор</Button>
        </>}
      </div>}
      {rows.length === 0 ? (
        <Empty className="border bg-card/50 py-14">
          <EmptyHeader>
            <EmptyMedia variant="icon" className="size-12 rounded-2xl bg-accent text-accent-foreground [&_svg]:size-6"><Users /></EmptyMedia>
            <EmptyTitle className="text-base">{filtered ? "Никого не нашли" : "Клиентов пока нет"}</EmptyTitle>
            <EmptyDescription>{filtered ? "Измените запрос или сбросьте фильтры." : "Добавьте первого клиента — или они появятся сами из почты и Telegram."}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            {filtered ? <Button variant="outline" onClick={resetFilters}>Сбросить фильтры</Button>
              : canEdit && <Button onClick={() => setCreating(true)}><Plus />Добавить клиента</Button>}
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <Card className={cn("hidden overflow-hidden p-0 md:block", pending && "opacity-70")}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Контрагент</TableHead>
                  <TableHead>Статус</TableHead>
                  <TableHead className="hidden lg:table-cell">Контакты</TableHead>
                  <TableHead className="text-right">Сделки / задачи</TableHead>
                  <TableHead className="hidden xl:table-cell">Ответственный</TableHead>
                  <TableHead className="text-right">Активность</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.id} className="cursor-pointer" onClick={() => router.push(`/clients/${r.id}`)}>
                    <TableCell className="max-w-72">
                      <div className="flex items-center gap-3">
                        {picker(r)}
                        <KindIcon kind={r.kind} />
                        <div className="min-w-0">
                          <Link href={`/clients/${r.id}`} className="block truncate font-medium hover:underline" onClick={(e) => e.stopPropagation()}>{r.name}</Link>
                          <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                            <span>{SEGMENTS[r.segment]}</span>
                            {r.inn ? <span className="tabular">ИНН {r.inn}</span> : null}
                            {r.tags.slice(0, 3).map((t) => <Tag key={t}>{t}</Tag>)}
                          </div>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell><ClientStatusBadge status={r.status} />
                      <Link className="mt-1 flex items-center gap-1 text-xs text-primary hover:underline" onClick={e=>e.stopPropagation()} href={"/documents/register?client="+r.id}><FolderOpen size={14}/>Документы</Link>
                    </TableCell>
                    <TableCell className="hidden max-w-56 text-sm text-muted-foreground lg:table-cell">
                      <div className="truncate tabular">{r.phone ?? ""}</div>
                      <div className="truncate">{r.email ?? ""}</div>
                    </TableCell>
                    <TableCell className="text-right tabular text-sm">
                      <span className={r.openDeals ? "" : "text-muted-foreground"}>{r.openDeals}</span>
                      <span className="text-muted-foreground"> / </span>
                      <span className={r.openTasks ? "" : "text-muted-foreground"}>{r.openTasks}</span>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground xl:table-cell">{r.ownerName ?? "—"}</TableCell>
                    <TableCell className="text-right text-sm whitespace-nowrap text-muted-foreground"><TimeAgo date={r.lastActivityAt ?? r.createdAt} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
          <div className="grid min-w-0 grid-cols-1 gap-2 md:hidden">
            {rows.map((r) => (
              <div key={r.id} className="flex min-w-0 items-center gap-2 rounded-xl border bg-card p-3">
                {picker(r)}
                <Link href={`/clients/${r.id}`} className="flex min-w-0 flex-1 items-center gap-2 active:bg-muted">
                <div className="min-w-0 flex-1">
                  <span className="block wrap-anywhere font-medium">{r.name}</span>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <small className="text-muted-foreground">{SEGMENTS[r.segment]}</small>
                    <ClientStatusBadge status={r.status} />
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted-foreground">
                    {[r.phone, r.openDeals ? `${r.openDeals} ${plural(r.openDeals, "сделка", "сделки", "сделок")}` : null].filter(Boolean).join(" · ")}{r.phone || r.openDeals ? " · " : ""}<TimeAgo date={r.lastActivityAt ?? r.createdAt} />
                  </div>
                </div>
                </Link>
                <Link aria-label={"Документы "+r.name} className="shrink-0 rounded-lg p-2 text-primary" href={"/documents/register?client="+r.id}><FolderOpen size={19}/></Link>
              </div>
            ))}
          </div>
        </>
      )}
      {pages>1 && <div className="flex justify-end">{pageLinks}</div>}
      <ClientFormDialog key={String(filters.segment)+cold} segment={filters.segment} cold={cold} open={creating} onOpenChange={setCreating} users={users} sources={sources} canLookup={canLookup} />
    </>
  );
}

function KindIcon({ kind }: { kind: "company" | "person" }) {
  const Icon = kind === "company" ? Building2 : UserRound;
  return <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground"><Icon className="size-4" /></span>;
}

function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="h-9 w-auto min-w-36 max-w-full sm:max-w-64">
        <SelectValue>{options.find(item => item.value === value)?.label ?? label}</SelectValue>
      </SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
