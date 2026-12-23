"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  ArrowLeft, Bot, Building2, CalendarDays, CheckCircle2, Globe, Handshake, ListChecks, Mail, MapPin, MessageSquareText, MoreHorizontal,
  Pencil, Phone, Pin, PinOff, Plus, RefreshCw, Send, Sparkles, Star, Trash2, UserRound, FileText, Activity as ActivityIcon,
} from "lucide-react";
import { PARTY_STATUS_LABELS } from "@/lib/crm/registry";
import { refreshClientRegistry } from "@/server/dadata-actions";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FieldGroup } from "@/components/ui/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ClientStatusBadge, StageBadge, Tag } from "@/components/crm/badges";
import { ClientFormDialog, type ClientInitial } from "@/components/crm/client-form";
import { SEGMENTS } from "@/lib/crm/constants";
import { DealFormDialog, type DealInitial } from "@/components/crm/deal-form";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import { TaskFormDialog } from "@/components/crm/task-form";
import { TaskItem, type TaskRow } from "@/components/crm/task-item";
import { UserAvatar } from "@/components/app/user-avatar";
import { TimeAgo } from "@/components/app/time-ago";
import { DocThumb, formatSize } from "@/components/documents/doc-icon";
import { DropZone, UploadButtons } from "@/components/documents/uploader";
import { useAi } from "@/components/app/ai-context";
import { ComposeDialog } from "@/components/mail/compose";
import { ACTIVITY_LABELS, CLIENT_KINDS, CLIENT_STATUSES, formatMoney, type ClientStatus } from "@/lib/crm/constants";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { addNote, deleteClient, deleteContact, deleteNote, mergeClients, saveContact, setClientStatus, toggleNotePin } from "@/server/crm-actions";
import { summarizeClient } from "@/server/ai/client-summary";
import { ClientPicker } from "@/components/crm/client-picker";
import { Combine } from "lucide-react";

type Contact = { id: string; name: string; position: string | null; phone: string | null; email: string | null; telegram: string | null; note: string | null; isPrimary: boolean };
type Deal = DealInitial & { stageName: string; stageColor: string; stageKind: "open" | "won" | "lost" };
type Note = { id: string; body: string; pinned: boolean; source: string; createdBy: string | null; authorName: string | null; createdAt: string };
type Ev = { id: string; type: string; summary: string; refType: string | null; refId: string | null; actorName: string | null; createdAt: string };
type Opt = { id: string; name: string };

const EVENT_ICONS: Record<string, React.ElementType> = {
  note_added: MessageSquareText, task_created: ListChecks, task_done: CheckCircle2, deal_created: Handshake, deal_stage: Handshake,
  contact_added: UserRound, email_in: Mail, email_out: Send, document_added: FileText, telegram: Bot, event: CalendarDays, ai: Sparkles,
};

export type Registry = { director: string | null; directorPost: string | null; okved: string | null; status: string | null; checkedAt: string | null };

export function ClientCard({ folderId, me, client, contacts, deals, tasks, notes, timeline, users, stages, sources, clients, documents, threads, mailAccounts, registry, canLookup, finance, snapshot }: {
  me: { id: string; role: string };
  /** «Сейчас по клиенту» (server-rendered). */
  snapshot?: React.ReactNode;
  registry: Registry; canLookup: boolean;
  finance: React.ReactNode;
  client: ClientInitial & { ownerName: string | null; createdAt: string };
  contacts: Contact[]; deals: Deal[]; tasks: TaskRow[]; notes: Note[]; timeline: Ev[];
  users: Opt[]; stages: { id: string; name: string; color: string }[]; sources: string[]; clients: Opt[];
  documents: { id: string; title: string; mime: string; size: number; hasThumb: number; createdAt: string; folderName: string | null }[]; folderId: string | null;
  threads: { id: string; subject: string; lastFrom: string | null; lastSnippet: string | null; lastMessageAt: string; unreadCount: number; messageCount: number }[];
  mailAccounts: { id: string; email: string }[];
}) {
  const [composing, setComposing] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeTarget, setMergeTarget] = useState("");
  const [brief, setBrief] = useState<string | null>(null);
  const [briefing, startBrief] = useTransition();
  const router = useRouter();
  const ai = useAi();
  const [editing, setEditing] = useState(false);
  const [dealDialog, setDealDialog] = useState<Deal | "new" | null>(null);
  const [taskDialog, setTaskDialog] = useState<TaskRow | "new" | null>(null);
  const [contactDialog, setContactDialog] = useState<Contact | "new" | null>(null);
  const [, start] = useTransition();
  const openTasks = tasks.filter((t) => t.status !== "done");
  const openDeals = deals.filter((d) => d.stageKind === "open");
  const pipeline = openDeals.reduce((s, d) => s + Number(d.amount ?? 0), 0);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div className="flex flex-col gap-4">
        <Link href={client.status==="cold" ? "/clients?status=cold" : "/clients?segment="+(client.segment ?? "unassigned")+(client.status==="archived" ? "&status=archived" : "")}
          className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Контрагенты</Link>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            {client.kind === "company" ? <Building2 className="size-6" /> : <UserRound className="size-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{client.name}</h1>
              <span className="rounded-lg bg-muted px-2 py-1 text-xs">{SEGMENTS[client.segment ?? "unassigned"]}</span>
              {client.status === "cold" && me.role !== "observer" && <Button size="sm" onClick={()=>start(async()=>{
                const result=await setClientStatus(client.id,"lead");
                if(!result.ok) toast.error(result.error ?? "Не удалось изменить статус");
                else router.refresh();
              })}>Взять в работу</Button>}
              {registry.status && registry.status !== "ACTIVE" ? (
                <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive" data-testid="registry-status">
                  {PARTY_STATUS_LABELS[registry.status] ?? registry.status}
                </span>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger aria-label={`${CLIENT_STATUSES[client.status].label} — изменить статус`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ClientStatusBadge status={client.status} />
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Статус</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={client.status} onValueChange={(v) => start(async () => { await setClientStatus(client.id, v as ClientStatus); router.refresh(); })}>
                    {Object.entries(CLIENT_STATUSES).map(([v, s]) => <DropdownMenuRadioItem key={v} value={v}>{s.label}</DropdownMenuRadioItem>)}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span>{CLIENT_KINDS[client.kind]}</span>
              {client.legalName ? <span>{client.legalName}</span> : null}
              {client.ownerName ? <span>Ответственный: {client.ownerName}</span> : null}
              {client.tags.map((t) => <Tag key={t}>{t}</Tag>)}
            </div>
          </div>
          {/* «Наблюдатель» only looks: no forms the server would refuse anyway. */}
          {me.role !== "observer" ? <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setTaskDialog("new")}><ListChecks />Задача</Button>
            <Button variant="outline" onClick={() => setDealDialog("new")}><Handshake />Сделка</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Ещё действия"><MoreHorizontal /></Button></DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setEditing(true)}><Pencil />Изменить карточку</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setContactDialog("new")}><UserRound />Добавить контакт</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setMerging(true)}><Combine />Объединить с дублем…</DropdownMenuItem>
                {me.role === "admin" ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem variant="destructive" onSelect={() => {
                      if (!confirm(`Удалить клиента «${client.name}»? Его сделки и задачи станут недоступны.`)) return;
                      start(async () => { await deleteClient(client.id); toast.success("Клиент удалён"); router.push("/clients"); });
                    }}><Trash2 />Удалить клиента</DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </div> : null}
        </div>
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg bg-border shadow-[var(--shadow-hairline)] sm:max-w-xl">
          <Stat label="Открытые сделки" value={String(openDeals.length)} />
          <Stat label="В воронке" value={formatMoney(pipeline)} />
          <Stat label="Задачи" value={String(openTasks.length)} />
        </div>
      </div>

      {snapshot}

      <Link className="inline-flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm font-medium text-primary hover:bg-muted" href={`/documents/register?client=${client.id}`}>
        <FileText size={17}/>Входящие, папки и график оплат →
      </Link>
      <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
        <Tabs defaultValue="feed" className="min-w-0">
          <TabsList className="w-full justify-start overflow-x-auto sm:w-fit">
            <TabsTrigger value="feed"><ActivityIcon />Лента</TabsTrigger>
            <TabsTrigger value="deals"><Handshake />Сделки {deals.length ? <span className="text-muted-foreground tabular">{deals.length}</span> : null}</TabsTrigger>
            <TabsTrigger value="tasks"><ListChecks />Задачи {openTasks.length ? <span className="text-muted-foreground tabular">{openTasks.length}</span> : null}</TabsTrigger>
            <TabsTrigger value="mail"><Mail />Почта {threads.length ? <span className="text-muted-foreground tabular">{threads.length}</span> : null}</TabsTrigger>
            <TabsTrigger value="docs"><FileText />Документы {documents.length ? <span className="text-muted-foreground tabular">{documents.length}</span> : null}</TabsTrigger>
          </TabsList>
          <TabsContent value="feed" className="mt-4 grid content-start gap-4">
            {me.role !== "observer" ? <NoteComposer clientId={client.id} /> : null}
            {notes.filter((n) => n.pinned).map((n) => <NoteCard key={n.id} n={n} clientId={client.id} me={me} />)}
            <Timeline events={timeline} notes={notes} clientId={client.id} me={me} />
          </TabsContent>
          <TabsContent value="deals" className="mt-4 grid content-start gap-2">
            {deals.length === 0 ? <EmptyLine text="Сделок пока нет" action="Создать сделку" onClick={() => setDealDialog("new")} /> : deals.map((d) => (
              <Link key={d.id} href={`/deals/${d.id}`} className="flex items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:bg-muted/50">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{d.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <StageBadge name={d.stageName} color={d.stageColor} />
                    {d.expectedCloseDate ? <span>до {formatDate(d.expectedCloseDate)}</span> : null}
                  </div>
                </div>
                <span className="font-medium tabular">{formatMoney(d.amount)}</span>
              </Link>
            ))}
            {deals.length && me.role !== "observer" ? <Button variant="ghost" className="w-fit" onClick={() => setDealDialog("new")}><Plus />Сделка</Button> : null}
          </TabsContent>
          <TabsContent value="tasks" className="mt-4">
            {tasks.length === 0 ? <EmptyLine text="Задач нет" action="Создать задачу" onClick={() => setTaskDialog("new")} /> : (
              <div className="grid gap-0.5">
                {tasks.map((t) => <TaskItem key={t.id} t={t} onEdit={setTaskDialog} showClient={false} />)}
                {me.role !== "observer" ? <Button variant="ghost" className="mt-2 w-fit" onClick={() => setTaskDialog("new")}><Plus />Задача</Button> : null}
              </div>
            )}
          </TabsContent>
          <TabsContent value="mail" className="mt-4 grid content-start gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm text-muted-foreground">{threads.length ? "Переписка с клиентом" : "Писем пока нет"}</span>
              <Button size="sm" onClick={() => setComposing(true)} disabled={!mailAccounts.length}><Send />Написать</Button>
            </div>
            {threads.map((t) => (
              <Link key={t.id} href={`/mail/${t.id}`} className="grid gap-0.5 rounded-xl border bg-card p-3 hover:bg-muted/50">
                <div className="flex items-center gap-2">
                  {t.unreadCount ? <span className="size-2 rounded-full bg-primary" aria-label="Не прочитано" /> : null}
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{t.subject || "(без темы)"}</span>
                  <TimeAgo date={t.lastMessageAt} className="shrink-0 text-xs text-muted-foreground" />
                </div>
                <span className="truncate text-xs text-muted-foreground">{t.lastFrom}: {t.lastSnippet}</span>
              </Link>
            ))}
          </TabsContent>
          <TabsContent value="docs" className="mt-4">
            <DropZone target={{ clientId: client.id }} className="grid gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {folderId ? <Link href={`/documents?folder=${folderId}`} className="text-sm text-primary hover:underline">Папка клиента →</Link> : null}
                <span className="ml-auto text-sm text-muted-foreground">Перетащите файлы сюда или</span>
                <UploadButtons compact target={{ clientId: client.id }} />
              </div>
              {documents.length === 0 ? <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Документов пока нет</p> : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {documents.map((d) => (
                    <Link key={d.id} href={`/documents/${d.id}`} className="overflow-hidden rounded-xl border bg-card hover:shadow-sm">
                      <DocThumb id={d.id} mime={d.mime} title={d.title} hasThumb={d.hasThumb} className="aspect-[4/3] border-b" />
                      <div className="p-2"><div className="truncate text-sm font-medium">{d.title}</div><div className="truncate text-xs text-muted-foreground">{d.folderName ? `${d.folderName} · ` : ""}{formatSize(d.size)} · {formatDate(d.createdAt)}</div></div>
                    </Link>
                  ))}
                </div>
              )}
            </DropZone>
          </TabsContent>
        </Tabs>

        <aside className="grid content-start gap-4">
          {finance}
          {ai ? (
          <Card className="gap-3">
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-sm"><Sparkles className="size-4 text-primary" />AI-сводка</CardTitle>
              <Button variant="ghost" size="sm" disabled={briefing} onClick={() => startBrief(async () => { const r = await summarizeClient(client.id); if (r.ok) setBrief(r.text ?? ""); else toast.error(r.error); })}>
                {briefing ? "Думаю…" : brief ? "Обновить" : "Получить"}
              </Button></CardHeader>
            <CardContent>
              {brief ? <p className="text-sm whitespace-pre-wrap" data-testid="client-brief">{brief}</p> : <p className="text-xs text-muted-foreground">Claude соберёт историю, сделки, письма и задачи и подскажет следующий шаг.</p>}
            </CardContent>
          </Card>
          ) : null}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-sm">Реквизиты и связь</CardTitle>
              <div className="flex">
                {canLookup && client.inn ? (
                  <Button variant="ghost" size="icon-sm" aria-label="Обновить реквизиты из реестра" title="Обновить из реестра (DaData)"
                    onClick={() => start(async () => { const r = await refreshClientRegistry(client.id); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); })}>
                    <RefreshCw />
                  </Button>
                ) : null}
                {me.role !== "observer" ? <Button variant="ghost" size="icon-sm" onClick={() => setEditing(true)} aria-label="Изменить реквизиты"><Pencil /></Button> : null}
              </div></CardHeader>
            <CardContent className="grid gap-2.5 text-sm">
              {client.phone ? <InfoRow icon={Phone}><a href={`tel:${client.phone}`} className="hover:underline tabular">{client.phone}</a></InfoRow> : null}
              {client.email ? <InfoRow icon={Mail}><a href={`mailto:${client.email}`} className="break-all hover:underline">{client.email}</a></InfoRow> : null}
              {client.website ? <InfoRow icon={Globe}><a href={client.website.startsWith("http") ? client.website : `https://${client.website}`} target="_blank" rel="noreferrer" className="break-all hover:underline">{client.website}</a></InfoRow> : null}
              {client.address ? <InfoRow icon={MapPin}>{client.address}</InfoRow> : null}
              {client.inn || client.kpp || client.ogrn ? (
                <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 rounded-lg bg-muted/50 p-2.5 text-xs tabular">
                  {client.inn ? <><dt className="text-muted-foreground">ИНН</dt><dd>{client.inn}</dd></> : null}
                  {client.kpp ? <><dt className="text-muted-foreground">КПП</dt><dd>{client.kpp}</dd></> : null}
                  {client.ogrn ? <><dt className="text-muted-foreground">ОГРН</dt><dd>{client.ogrn}</dd></> : null}
                  {registry.okved ? <><dt className="text-muted-foreground">ОКВЭД</dt><dd>{registry.okved}</dd></> : null}
                  {registry.status ? <><dt className="text-muted-foreground">Реестр</dt><dd>{PARTY_STATUS_LABELS[registry.status] ?? registry.status}{registry.checkedAt ? `, ${formatDate(registry.checkedAt)}` : ""}</dd></> : null}
                </dl>
              ) : null}
              {registry.director ? <InfoRow icon={UserRound}>{registry.director}{registry.directorPost ? <span className="text-muted-foreground"> — {registry.directorPost.toLowerCase()}</span> : null}</InfoRow> : null}
              {client.source ? <p className="text-xs text-muted-foreground">Источник: {client.source}</p> : null}
              {client.description ? <p className="whitespace-pre-wrap text-muted-foreground">{client.description}</p> : null}
              {!client.phone && !client.email && !client.inn && !client.address ? <p className="text-muted-foreground">Реквизиты не заполнены</p> : null}
              <p className="text-xs text-muted-foreground">В Рюрике с {formatDate(client.createdAt)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-sm">Контакты</CardTitle>
              {me.role !== "observer" ? <Button variant="ghost" size="icon-sm" onClick={() => setContactDialog("new")} aria-label="Добавить контакт"><Plus /></Button> : null}</CardHeader>
            <CardContent className="grid gap-1">
              {contacts.length === 0 ? <p className="text-sm text-muted-foreground">Контактных лиц нет</p> : contacts.map((ct) => (
                <button key={ct.id} type="button" onClick={() => setContactDialog(ct)} className="-mx-2 flex items-start gap-2.5 rounded-lg p-2 text-left hover:bg-muted/60">
                  <UserAvatar name={ct.name} className="size-8" />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="flex items-center gap-1 font-medium">{ct.name}{ct.isPrimary ? <Star className="size-3.5 fill-warning text-warning" aria-label="Основной" /> : null}</div>
                    {ct.position ? <div className="text-xs text-muted-foreground">{ct.position}</div> : null}
                    <div className="mt-0.5 grid text-xs text-muted-foreground">
                      {ct.phone ? <span className="tabular">{ct.phone}</span> : null}
                      {ct.email ? <span className="truncate">{ct.email}</span> : null}
                      {ct.telegram ? <span>@{ct.telegram}</span> : null}
                    </div>
                  </div>
                </button>
              ))}
            </CardContent>
          </Card>
        </aside>
      </div>

      <ClientFormDialog open={editing} onOpenChange={setEditing} initial={client} users={users} sources={sources} canLookup={canLookup} />
      <DealFormDialog open={!!dealDialog} onOpenChange={(o) => !o && setDealDialog(null)} initial={dealDialog === "new" ? null : dealDialog}
        clients={clients} stages={stages} users={users} defaultClientId={client.id} />
      <TaskFormDialog open={!!taskDialog} onOpenChange={(o) => !o && setTaskDialog(null)} initial={taskDialog === "new" ? null : taskDialog}
        clients={clients} users={users} defaultClientId={client.id} />
      <ContactDialog clientId={client.id} contact={contactDialog} onClose={() => setContactDialog(null)} />
      <FormDialog open={merging} onOpenChange={setMerging} title="Объединить с дублем" submitLabel="Объединить"
        description={`Все контакты, сделки, задачи, письма, документы и история «${client.name}» перейдут в выбранного клиента, а эта карточка будет удалена.`}
        onSubmit={async () => mergeTarget ? mergeClients(client.id, mergeTarget) : { ok: false, error: "Выберите клиента" }}
        onDone={() => router.push(`/clients/${mergeTarget}`)}>
        {() => <ClientPicker options={clients.filter((c) => c.id !== client.id)} label="Оставить карточку" onChange={setMergeTarget} />}
      </FormDialog>
      <ComposeDialog open={composing} onOpenChange={setComposing} accounts={mailAccounts}
        init={{ clientId: client.id, clientName: client.name, contactName: contacts.find((c) => c.isPrimary)?.name ?? contacts[0]?.name, to: [client.email, ...contacts.filter((c) => c.isPrimary).map((c) => c.email)].filter(Boolean).slice(0, 1).join(", ") }} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 bg-card px-3 py-2">
      <div className="truncate text-xs text-muted-foreground">{label}</div>
      <div className="truncate font-semibold tabular">{value}</div>
    </div>
  );
}

function InfoRow({ icon: Icon, children }: { icon: React.ElementType; children: React.ReactNode }) {
  return <div className="flex gap-2"><Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" /><div className="min-w-0">{children}</div></div>;
}

function EmptyLine({ text, action, onClick }: { text: string; action: string; onClick: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
      {text}
      <Button variant="outline" size="sm" onClick={onClick}><Plus />{action}</Button>
    </div>
  );
}

function NoteComposer({ clientId }: { clientId: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const submit = () => {
    const body = ref.current?.value.trim();
    if (!body) return;
    const fd = new FormData();
    fd.set("clientId", clientId);
    fd.set("body", body);
    start(async () => {
      const r = await addNote(fd);
      if (r.ok) { if (ref.current) ref.current.value = ""; router.refresh(); }
      else toast.error("Не удалось сохранить заметку");
    });
  };
  return (
    <div className="rounded-xl border bg-card p-2 focus-within:ring-2 focus-within:ring-ring/40">
      <Textarea ref={ref} placeholder="Заметка: о чём договорились, что важно помнить…" aria-label="Новая заметка"
        className="min-h-16 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
        onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); submit(); } }} />
      <div className="flex items-center justify-between px-1">
        <span className="text-xs text-muted-foreground">Ctrl+Enter — сохранить</span>
        <Button size="sm" onClick={submit} disabled={pending}>Сохранить</Button>
      </div>
    </div>
  );
}

function NoteCard({ n, clientId, me }: { n: Note; clientId: string; me: { id: string; role: string } }) {
  const [, start] = useTransition();
  const router = useRouter();
  return (
    <div className={cn("group rounded-xl border p-3", n.pinned ? "border-warning/40 bg-warning/5" : "bg-card")}>
      <div className="flex items-start gap-2">
        <p className="min-w-0 flex-1 text-sm whitespace-pre-wrap">{n.body}</p>
        <div className="flex opacity-60 group-hover:opacity-100">
          <Button variant="ghost" size="icon-xs" aria-label={n.pinned ? "Открепить" : "Закрепить"} onClick={() => start(async () => { await toggleNotePin(clientId, n.id, !n.pinned); router.refresh(); })}>
            {n.pinned ? <PinOff /> : <Pin />}
          </Button>
          {n.createdBy === me.id || me.role === "admin" ? (
            <Button variant="ghost" size="icon-xs" aria-label="Удалить заметку" onClick={() => confirm("Удалить заметку?") && start(async () => { const r = await deleteNote(clientId, n.id); if (!r.ok) toast.error(r.error); router.refresh(); })}><Trash2 /></Button>
          ) : null}
        </div>
      </div>
      <div className="mt-1.5 text-xs text-muted-foreground">{n.authorName ?? "Система"} · {formatDateTime(n.createdAt)}{n.source !== "app" ? ` · ${n.source === "telegram" ? "из Telegram" : n.source === "ai" ? "AI" : "из почты"}` : ""}</div>
    </div>
  );
}

/** Timeline filters: the history of talks, of documents, of money, of deals and tasks — or all of it. */
const FEED_FILTERS = [
  { id: "all", label: "Всё", types: null },
  { id: "talk", label: "Переговоры", types: ["note_added", "email_in", "email_out", "consultation", "telegram", "telegram_out", "event", "ai"] },
  { id: "docs", label: "Документы", types: ["document_added", "contract_terms", "billing_doc", "document"] },
  { id: "money", label: "Деньги", types: ["billing_status", "billing_doc", "payment", "invoice_paid"] },
  { id: "work", label: "Сделки и задачи", types: ["deal_created", "deal_stage", "deal_items", "task_created", "task_done", "task"] },
] as const;

function Timeline({ events, notes, clientId, me }: { events: Ev[]; notes: Note[]; clientId: string; me: { id: string; role: string } }) {
  const notesById = new Map(notes.map((n) => [n.id, n]));
  const [filter, setFilter] = useState<(typeof FEED_FILTERS)[number]["id"]>("all");
  const types = FEED_FILTERS.find((f) => f.id === filter)?.types as readonly string[] | null;
  const shown = types ? events.filter((e) => types.includes(e.type)) : events;
  const chips = (
    <div role="radiogroup" aria-label="Что показать в ленте" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none]">
      {FEED_FILTERS.map((f) => {
        const n = f.types ? events.filter((e) => (f.types as readonly string[]).includes(e.type)).length : events.length;
        return (
          <button key={f.id} type="button" role="radio" aria-checked={filter === f.id} onClick={() => setFilter(f.id)}
            className={cn("shrink-0 rounded-full border px-3 py-1 text-xs transition-colors", filter === f.id ? "border-primary bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>
            {f.label}{n ? <span className="ml-1 tabular opacity-70">{n}</span> : null}
          </button>
        );
      })}
    </div>
  );
  if (events.length === 0) return <p className="py-6 text-center text-sm text-muted-foreground">Событий пока нет</p>;
  return (
    <div className="grid gap-2">
    {chips}
    {shown.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">В этом разделе пока ничего нет</p> : null}
    <ol className="ry-stagger relative grid gap-1 before:absolute before:top-2 before:bottom-2 before:left-[15px] before:w-px before:bg-border">
      {shown.map((e) => {
        const n = e.refType === "note" && e.refId ? notesById.get(e.refId) : undefined;
        if (n?.pinned) return null;
        const Icon = EVENT_ICONS[e.type] ?? ActivityIcon;
        return (
          <li key={e.id} className="relative flex gap-3 py-1.5">
            <span className="z-10 flex size-8 shrink-0 items-center justify-center rounded-full border bg-background text-muted-foreground"><Icon className="size-4" /></span>
            <div className="min-w-0 flex-1 pt-1">
              {n ? <NoteCard n={n} clientId={clientId} me={me} /> : (
                <>
                  <div className="text-sm"><span className="text-muted-foreground">{ACTIVITY_LABELS[e.type] ?? e.type}:</span> {e.summary}</div>
                  <div className="text-xs text-muted-foreground">{e.actorName ?? "Система"} · <TimeAgo date={e.createdAt} /></div>
                </>
              )}
            </div>
          </li>
        );
      })}
    </ol>
    </div>
  );
}

function ContactDialog({ clientId, contact, onClose }: { clientId: string; contact: Contact | "new" | null; onClose: () => void }) {
  const router = useRouter();
  const [, start] = useTransition();
  const c = contact === "new" ? null : contact;
  return (
    <FormDialog
      open={!!contact} onOpenChange={(o) => !o && onClose()} title={c ? "Контакт" : "Новый контакт"}
      onSubmit={(fd) => saveContact(clientId, c?.id ?? null, fd)} onDone={() => router.refresh()}
    >
      {(e) => (
        <FieldGroup className="grid gap-4 sm:grid-cols-2">
          <TextField className="sm:col-span-2" name="name" label="Имя" defaultValue={c?.name} error={e.name} required autoFocus />
          <TextField className="sm:col-span-2" name="position" label="Должность" defaultValue={c?.position ?? ""} />
          <TextField name="phone" label="Телефон" type="tel" defaultValue={c?.phone ?? ""} />
          <TextField name="email" label="Email" type="email" defaultValue={c?.email ?? ""} error={e.email} />
          <TextField name="telegram" label="Telegram" defaultValue={c?.telegram ?? ""} placeholder="@username" />
          <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" name="isPrimary" defaultChecked={c?.isPrimary} className="size-4 accent-[var(--primary)]" />Основной контакт</label>
          <TextField className="sm:col-span-2" multiline name="note" label="Заметка" defaultValue={c?.note ?? ""} />
          {c ? (
            <Button type="button" variant="ghost" className="w-fit text-destructive sm:col-span-2"
              onClick={() => confirm(`Удалить контакт ${c.name}?`) && start(async () => { await deleteContact(clientId, c.id); onClose(); router.refresh(); })}>
              <Trash2 />Удалить контакт
            </Button>
          ) : null}
        </FieldGroup>
      )}
    </FormDialog>
  );
}
