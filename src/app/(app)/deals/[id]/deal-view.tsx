"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import { ArrowLeft, Building2, CalendarDays, CalendarPlus, FileText, ListChecks, Mail, MessageSquareText, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { FieldGroup } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { StageBadge, StageDot } from "@/components/crm/badges";
import { DealFormDialog } from "@/components/crm/deal-form";
import { FormDialog } from "@/components/crm/form-dialog";
import { TextField } from "@/components/crm/fields";
import { TaskFormDialog } from "@/components/crm/task-form";
import { TaskItem, type TaskRow } from "@/components/crm/task-item";
import { DocThumb, formatSize } from "@/components/documents/doc-icon";
import { TimeAgo } from "@/components/app/time-ago";
import { DropZone, UploadButtons } from "@/components/documents/uploader";
import { ACTIVITY_LABELS, formatMoney } from "@/lib/crm/constants";
import { formatDate, formatDateTime, formatDue } from "@/lib/format";
import { addNote, deleteDeal, moveDeal } from "@/server/crm-actions";
import { saveEvent } from "@/server/calendar/actions";

type Deal = {
  id: string; title: string; amount: string | null; currency: string; stageId: string; clientId: string; expectedCloseDate: string | null; ownerId: string | null;
  description: string | null; closedAt: string | null; createdAt: string; clientName: string; stageName: string; stageColor: string; stageKind: string; ownerName: string | null;
};

export function DealView({ deal, stages, users, clients, tasks, events, docs, notes, timeline, threads, billing }: {
  meId: string; billing: React.ReactNode; deal: Deal & Record<string, unknown>; stages: { id: string; name: string; color: string }[]; users: { id: string; name: string }[]; clients: { id: string; name: string }[];
  tasks: TaskRow[]; events: { id: string; title: string; startAt: string; allDay: boolean; location: string | null }[];
  docs: { id: string; title: string; mime: string; size: number; hasThumb: number; createdAt: string }[];
  notes: { id: string; body: string; authorName: string | null; createdAt: string }[];
  timeline: { id: string; type: string; summary: string; actorName: string | null; createdAt: string }[];
  threads: { id: string; subject: string; lastMessageAt: string; lastFrom: string | null }[];
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [taskDialog, setTaskDialog] = useState<TaskRow | "new" | null>(null);
  const [eventDialog, setEventDialog] = useState(false);
  const note = useRef<HTMLTextAreaElement>(null);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <Link href="/deals" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Сделки</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{deal.title}</h1>
            <DropdownMenu>
              <DropdownMenuTrigger aria-label={`${deal.stageName} — изменить этап`} className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <StageBadge name={deal.stageName} color={deal.stageColor} />
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                <DropdownMenuLabel>Этап</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={deal.stageId} onValueChange={(v) => start(async () => { await moveDeal(deal.id, v, 0); router.refresh(); })}>
                  {stages.map((s) => <DropdownMenuRadioItem key={s.id} value={s.id}><StageDot color={s.color} />{s.name}</DropdownMenuRadioItem>)}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <Link href={`/clients/${deal.clientId}`} className="inline-flex items-center gap-1 text-primary hover:underline"><Building2 className="size-4" />{deal.clientName}</Link>
            <span className="font-medium text-foreground tabular">{formatMoney(deal.amount, deal.currency)}</span>
            {deal.expectedCloseDate ? <span>закрытие до {formatDate(deal.expectedCloseDate)}</span> : null}
            {deal.ownerName ? <span>ответственный: {deal.ownerName}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setTaskDialog("new")}><ListChecks />Задача</Button>
          <Button variant="outline" onClick={() => setEventDialog(true)}><CalendarPlus />Встреча</Button>
          <Button variant="outline" size="icon" aria-label="Изменить сделку" onClick={() => setEditing(true)}><Pencil /></Button>
          <Button variant="ghost" size="icon" aria-label="Удалить сделку" onClick={() => confirm("Удалить сделку?") && start(async () => { await deleteDeal(deal.id); router.push("/deals"); })}><Trash2 /></Button>
        </div>
      </div>
      {deal.description ? <p className="max-w-3xl text-sm whitespace-pre-wrap text-muted-foreground">{deal.description}</p> : null}

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="grid content-start gap-4">
          {billing}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-sm"><ListChecks className="size-4" />Задачи по сделке</CardTitle>
              <Button variant="ghost" size="icon-sm" aria-label="Новая задача" onClick={() => setTaskDialog("new")}><Plus /></Button></CardHeader>
            <CardContent className="grid gap-0.5">
              {tasks.length ? tasks.map((t) => <TaskItem key={t.id} t={t} onEdit={setTaskDialog} showClient={false} />) : <p className="text-sm text-muted-foreground">Задач нет</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><MessageSquareText className="size-4" />Заметки</CardTitle></CardHeader>
            <CardContent className="grid gap-3">
              <div className="flex gap-2">
                <Textarea ref={note} rows={2} placeholder="Заметка по сделке" aria-label="Заметка по сделке" className="min-h-12" />
                <Button className="self-end" onClick={() => {
                  const body = note.current?.value.trim();
                  if (!body) return;
                  const fd = new FormData(); fd.set("clientId", deal.clientId); fd.set("dealId", deal.id); fd.set("body", body);
                  start(async () => { const r = await addNote(fd); if (r.ok && note.current) note.current.value = ""; router.refresh(); });
                }}>Сохранить</Button>
              </div>
              {notes.map((n) => (
                <div key={n.id} className="rounded-lg border p-3 text-sm">
                  <p className="whitespace-pre-wrap">{n.body}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{n.authorName} · {formatDateTime(n.createdAt)}</p>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-sm"><FileText className="size-4" />Документы сделки</CardTitle>
              <UploadButtons compact target={{ clientId: deal.clientId, dealId: deal.id }} /></CardHeader>
            <CardContent>
              <DropZone target={{ clientId: deal.clientId, dealId: deal.id }}>
                {docs.length ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {docs.map((d) => (
                      <Link key={d.id} href={`/documents/${d.id}`} className="overflow-hidden rounded-xl border bg-card hover:shadow-sm">
                        <DocThumb id={d.id} mime={d.mime} title={d.title} hasThumb={d.hasThumb} className="aspect-[4/3] border-b" />
                        <div className="p-2"><div className="truncate text-sm font-medium">{d.title}</div><div className="text-xs text-muted-foreground">{formatSize(d.size)}</div></div>
                      </Link>
                    ))}
                  </div>
                ) : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Перетащите сюда договор, счёт или КП</p>}
              </DropZone>
            </CardContent>
          </Card>
        </div>
        <aside className="grid content-start gap-4">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><CalendarDays className="size-4" />Встречи</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {events.length ? events.map((e) => (
                <Link key={e.id} href="/calendar?view=agenda" className="grid hover:opacity-80"><span className="font-medium">{e.title}</span><span className="text-xs text-muted-foreground">{formatDue(e.startAt, !e.allDay).label}{e.location ? ` · ${e.location}` : ""}</span></Link>
              )) : <p className="text-muted-foreground">Встреч нет</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2 text-sm"><Mail className="size-4" />Переписка с клиентом</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {threads.length ? threads.map((t) => (
                <Link key={t.id} href={`/mail/${t.id}`} className="grid hover:opacity-80"><span className="truncate font-medium">{t.subject || "(без темы)"}</span><span className="truncate text-xs text-muted-foreground">{t.lastFrom} · <TimeAgo date={t.lastMessageAt} /></span></Link>
              )) : <p className="text-muted-foreground">Писем нет</p>}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-sm">История</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {timeline.map((a) => (
                <div key={a.id}><span className="text-muted-foreground">{ACTIVITY_LABELS[a.type] ?? a.type}:</span> {a.summary}<div className="text-xs text-muted-foreground">{a.actorName ?? "Система"} · <TimeAgo date={a.createdAt} /></div></div>
              ))}
              <p className="text-xs text-muted-foreground">Создана {formatDate(deal.createdAt)}</p>
            </CardContent>
          </Card>
        </aside>
      </div>

      <DealFormDialog open={editing} onOpenChange={setEditing} initial={deal} clients={clients} stages={stages} users={users} />
      <TaskFormDialog open={!!taskDialog} onOpenChange={(o) => !o && setTaskDialog(null)} initial={taskDialog === "new" ? null : taskDialog}
        clients={clients} users={users} defaultClientId={deal.clientId} defaultDealId={deal.id} />
      <FormDialog open={eventDialog} onOpenChange={setEventDialog} title="Встреча по сделке" submitLabel="Создать"
        onSubmit={(fd) => { fd.set("clientId", deal.clientId); fd.set("dealId", deal.id); fd.set("allDay", "false"); fd.set("attendeeIds", ""); fd.set("remindMinutes", "30"); return saveEvent(null, fd); }}
        onDone={() => router.refresh()}>
        {(e) => (
          <FieldGroup className="grid gap-4 sm:grid-cols-2">
            <TextField className="sm:col-span-2" name="title" label="Название" defaultValue={`Встреча: ${deal.title}`} error={e.title} />
            <TextField name="date" label="Дата" type="date" error={e.date} required />
            <TextField name="start" label="Начало" type="time" defaultValue="10:00" />
            <TextField className="sm:col-span-2" name="location" label="Место" />
          </FieldGroup>
        )}
      </FormDialog>
    </div>
  );
}
