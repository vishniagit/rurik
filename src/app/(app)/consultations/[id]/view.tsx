"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeft, Ban, Building2, CheckCircle2, Loader2, Paperclip, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConsultationDialog, type ConsultationInitial, type ConsultingOptions } from "@/components/consulting/consultation-dialog";
import { billAmount, FORMAT_LABELS, formatMinutes, STATUS_LABELS } from "@/lib/consulting/labels";
import { formatDateTime } from "@/lib/format";
import { formatSize } from "@/components/documents/doc-icon";
import { UploadButtons } from "@/components/documents/uploader";
import { cancelConsultationAction, deleteConsultation, finishConsultationAction, saveConsultationNotes } from "@/server/consulting/actions";

type C = ConsultationInitial & {
  status: "planned" | "done" | "cancelled" | "no_show"; summary: string | null; nextSteps: string | null; startAt: string; billingDocId: string | null; packageId: string | null; packageMinutes: number | null;
};

export function ConsultationView({ files, c, clientName, consultantName, invoiceNumber, packageTitle, options, readOnly, isAdmin, noShowBillable }: {
  files: { id: string; title: string; size: number }[]; c: C; clientName: string; consultantName: string | null; invoiceNumber: string | null; packageTitle: string | null;
  options: ConsultingOptions; readOnly: boolean; isAdmin: boolean; noShowBillable: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [noShow, setNoShow] = useState(c.status === "no_show");
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const locked = !!c.billingDocId || c.status === "cancelled" || readOnly;
  const overflow = c.packageId ? Math.max(0, c.durationMin - (c.packageMinutes ?? c.durationMin)) : 0;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Link href="/consultations" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Консультации</Link>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{c.topic}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {formatDateTime(c.startAt)} · {formatMinutes(c.durationMin)} · {FORMAT_LABELS[c.format as keyof typeof FORMAT_LABELS].toLowerCase()} · {consultantName ?? "без консультанта"} · <b>{STATUS_LABELS[c.status]}</b>
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-sm">
            <Link href={`/clients/${c.clientId}`} className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-1 text-xs font-medium text-accent-foreground hover:underline"><Building2 className="size-3.5" />{clientName}</Link>
            {c.location ? /^https?:\/\//.test(c.location) ? <a href={c.location} target="_blank" rel="noreferrer" className="text-primary hover:underline">Открыть ссылку на встречу</a> : <span>{c.location}</span> : null}
            <span className="text-muted-foreground">
              {c.packageId ? `Списана из абонемента «${packageTitle}»${overflow ? `, сверх него ${formatMinutes(overflow)} (${new Intl.NumberFormat("ru-RU").format(billAmount(c))} ₽)` : ""}` : null}
              {c.billingDocId ? <>{c.packageId ? " · " : null}<Link href={`/billing/${c.billingDocId}`} className="text-primary hover:underline">Счёт № {invoiceNumber}</Link></> : null}
              {!c.packageId && !c.billingDocId ? (c.billable ? `Стоимость ${new Intl.NumberFormat("ru-RU").format(Number(c.price))} ₽` : "Бесплатная") : null}
            </span>
          </div>
        </div>
        {!readOnly ? (
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => setEditing(true)} disabled={!!c.billingDocId}><Pencil />Изменить</Button>
            {c.status === "planned" ? <Button variant="ghost" onClick={() => { if (confirm("Отменить консультацию?")) run(() => cancelConsultationAction(c.id)); }}><Ban />Отменить</Button> : null}
            {isAdmin && !c.billingDocId ? <Button variant="ghost" size="icon" aria-label="Удалить" onClick={() => { if (confirm("Удалить консультацию?")) start(async () => { const r = await deleteConsultation(c.id); if (r.ok) router.push("/consultations"); else toast.error(r.error); }); }}><Trash2 /></Button> : null}
          </div>
        ) : null}
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Итоги</CardTitle>
          <CardDescription>{locked ? (c.billingDocId && c.status === "done" && !readOnly ? "В счёте: можно поправить только текст" : "Изменить нельзя") : "Отметьте, как прошла встреча: из этого считаются абонементы и счета"}</CardDescription>
        </CardHeader>
        <CardContent>
          {locked && c.billingDocId && c.status === "done" && !readOnly ? (
            // In an invoice: duration, status and price are fixed, but the text of the results can still be corrected.
            <form className="grid gap-4" action={(fd) => run(() => saveConsultationNotes(c.id, fd))}>
              <Field><FieldLabel htmlFor="n-sum">Что обсудили и решили</FieldLabel><Textarea id="n-sum" name="summary" rows={5} defaultValue={c.summary ?? ""} /></Field>
              <Field><FieldLabel htmlFor="n-next">Следующий шаг</FieldLabel><Input id="n-next" name="nextSteps" defaultValue={c.nextSteps ?? ""} /></Field>
              <p className="text-xs text-muted-foreground">Консультация уже в счёте: длительность и оплата не меняются, текст итогов — можно.</p>
              <Button type="submit" variant="outline" className="w-fit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить текст итогов</Button>
            </form>
          ) : locked ? (
            <div className="grid gap-3 text-sm">
              <p className="whitespace-pre-wrap">{c.summary || "Итоги не записаны"}</p>
              {c.nextSteps ? <p className="whitespace-pre-wrap text-muted-foreground">Дальше: {c.nextSteps}</p> : null}
            </div>
          ) : (
            <form className="grid gap-4" action={(fd) => run(() => finishConsultationAction(c.id, fd))}>
              <input type="hidden" name="status" value={noShow ? "no_show" : "done"} />
              <div role="radiogroup" aria-label="Как прошла" className="flex gap-2">
                <Button type="button" size="sm" role="radio" aria-checked={!noShow} variant={!noShow ? "default" : "outline"} onClick={() => setNoShow(false)}><CheckCircle2 />Проведена</Button>
                <Button type="button" size="sm" role="radio" aria-checked={noShow} variant={noShow ? "default" : "outline"} onClick={() => setNoShow(true)}>Клиент не пришёл</Button>
              </div>
              {!noShow ? (
                <>
                  <Field><FieldLabel htmlFor="f-sum">Что обсудили и решили</FieldLabel><Textarea id="f-sum" name="summary" rows={5} defaultValue={c.summary ?? ""} /></Field>
                  <Field><FieldLabel htmlFor="f-next">Следующий шаг</FieldLabel><Input id="f-next" name="nextSteps" defaultValue={c.nextSteps ?? ""} placeholder="Например: прислать план работ в пятницу" /></Field>
                  {c.status === "planned" ? <Field orientation="horizontal"><Switch id="f-task" name="createTask" defaultChecked /><FieldLabel htmlFor="f-task">Создать задачу из следующего шага</FieldLabel></Field> : null}
                </>
              ) : null}
              <div className="flex flex-wrap items-end gap-4">
                <Field className="max-w-40"><FieldLabel htmlFor="f-dur">Фактически, мин</FieldLabel><Input id="f-dur" name="durationMin" type="number" min={5} defaultValue={c.durationMin} /></Field>
                <Field orientation="horizontal" className="w-auto" key={String(noShow)}><Switch id="f-bill" name="billable" defaultChecked={noShow ? noShowBillable : c.billable} /><FieldLabel htmlFor="f-bill">Оплачивается</FieldLabel></Field>
              </div>
              <Button type="submit" className="w-fit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить итоги</Button>
            </form>
          )}
        </CardContent>
      </Card>
      <Card data-testid="consultation-files">
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base">Материалы</CardTitle>
            <CardDescription>Лежат в папке клиента, в подпапке «Консультации»</CardDescription>
          </div>
          {!readOnly ? <UploadButtons compact target={{ consultationId: c.id }} /> : null}
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {files.length === 0 ? <p className="text-muted-foreground">Файлов нет</p> : files.map((f) => (
            <Link key={f.id} href={`/documents/${f.id}`} className="-mx-2 flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
              <Paperclip className="size-4 shrink-0" /><span className="min-w-0 flex-1 truncate">{f.title}</span><span className="text-xs text-muted-foreground">{formatSize(f.size)}</span>
            </Link>
          ))}
        </CardContent>
      </Card>
      {editing ? <ConsultationDialog open onOpenChange={setEditing} options={options} initial={c} /> : null}
    </div>
  );
}
