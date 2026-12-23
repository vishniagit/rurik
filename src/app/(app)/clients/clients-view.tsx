"use client";

import Link from "next/link";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { Building2, FolderOpen, Inbox, Plus, Search, Snowflake, UserRound, Users } from "lucide-react";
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

type Row = {
  segment: Segment;
  id: string; kind: "company" | "person"; name: string; inn: string | null; phone: string | null; email: string | null;
  status: ClientStatus; tags: string[]; ownerName: string | null; lastActivityAt: string | null; createdAt: string; openDeals: number; openTasks: number;
};

export function ClientsView({ rows, users, sources, tags, filters, canLookup, counts, canEdit, more = false }: {
  counts: Record<Segment | "all" | "cold",number>; canEdit:boolean;
  rows: Row[]; users: { id: string; name: string }[]; sources: string[]; tags: string[]; canLookup: boolean; more?: boolean;
  filters: { segment?: Segment; q?: string; status?: string; owner?: string; tag?: string; sort?: string };
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [q, setQ] = useState(filters.q ?? "");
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
    aria-label={"Выбрать "+r.name} disabled={saving} checked={chosen.some(c=>c.id===r.id)}
    onClick={e=>e.stopPropagation()} onChange={e=>choose(e.target.checked ? [...chosen.map(c=>c.id),r.id] : chosen.filter(c=>c.id!==r.id).map(c=>c.id))}/>;

  const setParam = (key: string, value: string | undefined) => {
    const next = new URLSearchParams(params.toString());
    if (!value || value === "all" || (key === "sort" && value === "recent")) next.delete(key);
    else next.set(key, value);
    start(() => router.replace(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };

  useEffect(() => {
    const t = setTimeout(() => { if ((filters.q ?? "") !== q) setParam("q", q.trim() || undefined); }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  const cold = filters.status === "cold";
  const register = "/documents/register?" + (filters.segment ? "segment=" + filters.segment + "&" : "");
  const filtered = !!(filters.q || filters.status || filters.segment || (filters.owner && filters.owner !== "all") || filters.tag);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap items-center gap-1 rounded-xl border bg-card p-1" aria-label="Группы контрагентов">
          {Object.entries({all:"В работе", ...SEGMENTS, cold:"Холодные лиды"}).map(([value,label]) => {
            const active = (cold ? "cold" : filters.segment ?? "all") === value;
            const next = new URLSearchParams(params.toString());
            next.delete("segment");
            if (cold || value==="all") next.delete("status");
            if (value === "cold") next.set("status","cold");
            else if (value !== "all") next.set("segment",value);
            return <Link key={value} href={pathname + (next.size ? "?" + next : "")} aria-current={active ? "page" : undefined}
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
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Название, ИНН, телефон, email, контакт…" className="h-9 pl-8" aria-label="Поиск клиентов" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          {canEdit && <Button onClick={() => setCreating(true)} className="h-9"><Plus />{cold ? "Холодный лид" : "Контрагент"}</Button>}
        </div>
      </div>

      <p className={cn("text-sm text-muted-foreground transition-opacity", pending && "opacity-50")} aria-live="polite">
        {more ? `Показаны первые ${rows.length} контрагентов — уточните поиск или фильтры, чтобы найти остальных` : <>{rows.length} {plural(rows.length, "контрагент", "контрагента", "контрагентов")}{filtered ? " по фильтру" : ""}</>}
      </p>

      {canEdit && rows.length>0 && <div className={cn("flex flex-wrap items-center gap-3 text-sm",chosen.length>0 && "rounded-xl border bg-card p-3 shadow-sm")}>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-4 accent-primary" disabled={saving}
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
            {filtered ? <Button variant="outline" onClick={() => { setQ(""); router.replace(pathname); }}>Сбросить фильтры</Button>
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
          <div className="grid grid-cols-1 gap-2 md:hidden">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center gap-3 rounded-xl border bg-card p-3">
                {picker(r)}
                <Link href={`/clients/${r.id}`} className="flex min-w-0 flex-1 items-center gap-2 active:bg-muted">
                <KindIcon kind={r.kind} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{r.name}<small className="block text-muted-foreground">{SEGMENTS[r.segment]}</small></span>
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
      <SelectTrigger aria-label={label} className="h-9 w-auto min-w-36"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
    </Select>
  );
}
