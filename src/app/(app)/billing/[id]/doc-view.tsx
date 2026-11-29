"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeft, Ban, CheckCheck, Download, FileDown, Loader2, MoreHorizontal, Plus, RefreshCw, Send, Trash2, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { ComposeForm } from "@/components/mail/compose";
import { BillingStatusBadge } from "@/components/billing/badges";
import { IssueDialog } from "@/components/billing/issue-dialog";
import type { ProductOption } from "@/components/billing/lines-editor";
import { formatQty, formatRub, KIND_LABELS, KIND_SHORT, vatLine, type VatRate } from "@/lib/billing/calc";
import { formatMoney } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { addPayment, deleteBillingDoc, deletePayment, regenerateBillingDoc, setBillingStatus } from "@/server/billing/actions";

type Line = { name: string; unit: string; qty: number; price: number; discountPct: number; vatRate: VatRate; amount: number; vat: number };
type Doc = {
  id: string; kind: "quote" | "invoice" | "act" | "contract"; number: string; date: string; dueDate: string | null; status: string; total: string; vatTotal: string;
  paidTotal: string; lines: Line[]; note: string | null; documentId: string | null; clientId: string; dealId: string | null; sentAt: string | null; title: string;
};

const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date());

export function BillingDocView({ doc, isAdmin, fileName, fileVersion, clientName, dealTitle, authorName, recipient, payments, related, base, accounts, products, defaultVat }: {
  doc: Doc; isAdmin: boolean; fileName: string | null; fileVersion: number; clientName: string; dealTitle: string | null; authorName: string | null;
  recipient: { email: string; name: string };
  payments: { id: string; amount: string; date: string; purpose: string | null; source: string; payerName: string | null }[];
  related: { id: string; kind: Doc["kind"]; number: string; date: string; status: string }[];
  base: { id: string; kind: Doc["kind"]; number: string; date: string } | null;
  accounts: { id: string; email: string }[]; products: ProductOption[]; defaultVat: VatRate;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sending, setSending] = useState(false);
  const [paying, setPaying] = useState(false);
  const [derive, setDerive] = useState<"act" | "invoice" | "contract" | null>(null);
  const rates = [...new Set(doc.lines.map((l) => l.vatRate))];
  const debt = Number(doc.total) - Number(doc.paidTotal);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  const pdfUrl = doc.documentId ? `/api/documents/${doc.documentId}/file?inline=1&v=${fileVersion}` : null;
  const subject = `${KIND_LABELS[doc.kind]} № ${doc.number} от ${formatDate(doc.date)}`;
  const body = {
    invoice: `Добрый день${recipient.name ? `, ${recipient.name}` : ""}!\n\nНаправляем счёт № ${doc.number} на сумму ${formatRub(Number(doc.total))} ₽${doc.dueDate ? `, оплатить до ${formatDate(doc.dueDate)}` : ""}.\nПросим подтвердить получение.`,
    quote: `Добрый день${recipient.name ? `, ${recipient.name}` : ""}!\n\nНаправляем коммерческое предложение${doc.dueDate ? ` (действует до ${formatDate(doc.dueDate)})` : ""}.\nБудем рады ответить на вопросы.`,
    act: `Добрый день${recipient.name ? `, ${recipient.name}` : ""}!\n\nНаправляем акт № ${doc.number}. Просим подписать и вернуть скан.`,
    contract: `Добрый день${recipient.name ? `, ${recipient.name}` : ""}!\n\nНаправляем договор № ${doc.number} для подписания.`,
  }[doc.kind];

  return (
    <div className="grid gap-4">
      <Link href="/billing" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Финансы</Link>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{doc.title}</h1>
            <BillingStatusBadge kind={doc.kind} status={doc.status} dueDate={doc.dueDate} total={doc.total} paidTotal={doc.paidTotal} />
          </div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-sm text-muted-foreground">
            <Link href={`/clients/${doc.clientId}`} className="hover:underline">{clientName}</Link>
            {doc.dealId && dealTitle ? <Link href={`/deals/${doc.dealId}`} className="hover:underline">Сделка «{dealTitle}»</Link> : null}
            {base ? <Link href={`/billing/${base.id}`} className="hover:underline">на основании: {KIND_SHORT[base.kind]} № {base.number}</Link> : null}
            {authorName ? <span>Выставил(а): {authorName}</span> : null}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => setSending(true)} disabled={!doc.documentId}><Send />Отправить письмом</Button>
          {doc.kind === "invoice" && doc.status !== "paid" && doc.status !== "cancelled" ? <Button variant="outline" onClick={() => setPaying(true)}><Wallet />Оплата</Button> : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" aria-label="Ещё действия"><MoreHorizontal /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {pdfUrl ? <DropdownMenuItem asChild><a href={`/api/documents/${doc.documentId}/file`}><Download />Скачать PDF</a></DropdownMenuItem> : null}
              <DropdownMenuItem asChild><a href={`/api/billing/${doc.id}/docx`}><FileDown />Скачать DOCX для правки</a></DropdownMenuItem>
              <DropdownMenuItem onSelect={() => run(() => regenerateBillingDoc(doc.id))}><RefreshCw />Пересобрать PDF</DropdownMenuItem>
              <DropdownMenuSeparator />
              {doc.kind === "invoice" || doc.kind === "quote" ? <DropdownMenuItem onSelect={() => setDerive("act")}><Plus />Акт на основании</DropdownMenuItem> : null}
              {doc.kind === "quote" ? <DropdownMenuItem onSelect={() => setDerive("invoice")}><Plus />Счёт по этому КП</DropdownMenuItem> : null}
              {doc.kind === "quote" || doc.kind === "invoice" ? <DropdownMenuItem onSelect={() => setDerive("contract")}><Plus />Договор на основании</DropdownMenuItem> : null}
              {doc.status === "draft" ? <DropdownMenuItem onSelect={() => run(() => setBillingStatus(doc.id, "sent"))}><Send />Отметить отправленным</DropdownMenuItem> : null}
              {(doc.kind === "act" || doc.kind === "contract") && doc.status !== "signed" ? <DropdownMenuItem onSelect={() => run(() => setBillingStatus(doc.id, "signed"))}><CheckCheck />Отметить подписанным</DropdownMenuItem> : null}
              {doc.status !== "cancelled" ? <DropdownMenuItem onSelect={() => { if (confirm("Отменить документ? Номер останется занятым.")) run(() => setBillingStatus(doc.id, "cancelled")); }}><Ban />Отменить</DropdownMenuItem> : null}
              {isAdmin ? (
                <DropdownMenuItem variant="destructive" onSelect={() => { if (confirm("Удалить документ?")) start(async () => { await deleteBillingDoc(doc.id); router.push("/billing"); }); }}>
                  <Trash2 />Удалить
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_22rem]">
        <Card className="overflow-hidden py-0">
          {pdfUrl ? <iframe title={doc.title} src={pdfUrl} className="h-[75vh] w-full bg-muted" /> : (
            <CardContent className="grid gap-3 py-8 text-center text-sm text-muted-foreground">
              PDF ещё не собран.
              <Button className="mx-auto w-fit" onClick={() => run(() => regenerateBillingDoc(doc.id))} disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}Собрать PDF</Button>
            </CardContent>
          )}
        </Card>
        <div className="grid content-start gap-4">
          <Card className="gap-3">
            <CardHeader><CardTitle className="text-sm">Позиции</CardTitle></CardHeader>
            <CardContent className="grid gap-2 text-sm">
              {doc.lines.map((l, i) => (
                <div key={i} className="flex gap-2">
                  <span className="min-w-0 flex-1">{l.name}<span className="block text-xs text-muted-foreground">{formatQty(l.qty)} {l.unit} × {formatRub(l.price)}{l.discountPct ? ` − ${l.discountPct}%` : ""}</span></span>
                  <span className="tabular">{formatRub(l.amount)}</span>
                </div>
              ))}
              <div className="mt-1 border-t pt-2 text-right tabular">
                <div className="font-semibold">Итого: {formatRub(Number(doc.total))} ₽</div>
                <div className="text-xs text-muted-foreground">{vatLine(rates, Number(doc.vatTotal))}{Number(doc.vatTotal) ? " ₽" : ""}</div>
              </div>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Дата</dt><dd>{formatDate(doc.date)}</dd>
                {doc.dueDate ? <><dt className="text-muted-foreground">{doc.kind === "quote" ? "Действует до" : "Оплатить до"}</dt><dd>{formatDate(doc.dueDate)}</dd></> : null}
                {doc.sentAt ? <><dt className="text-muted-foreground">Отправлен</dt><dd>{formatDate(doc.sentAt)}</dd></> : null}
                {fileName ? <><dt className="text-muted-foreground">Файл</dt><dd className="truncate">{fileName}</dd></> : null}
              </dl>
            </CardContent>
          </Card>
          {doc.kind === "invoice" ? (
            <Card className="gap-3">
              <CardHeader><CardTitle className="text-sm">Оплаты</CardTitle></CardHeader>
              <CardContent className="grid gap-2 text-sm">
                {payments.length === 0 ? <p className="text-muted-foreground">Оплат пока нет</p> : payments.map((p) => (
                  <div key={p.id} className="flex items-start gap-2" data-testid="payment-row">
                    <span className="min-w-0 flex-1">{formatDate(p.date)} · {p.source === "bank" ? "из выписки" : "вручную"}{p.purpose ? <span className="block truncate text-xs text-muted-foreground">{p.purpose}</span> : null}</span>
                    <span className="tabular font-medium">{formatMoney(p.amount)}</span>
                    {isAdmin ? <Button variant="ghost" size="icon-xs" aria-label="Удалить оплату" onClick={() => { if (confirm("Удалить оплату?")) run(() => deletePayment(p.id)); }}><Trash2 /></Button> : null}
                  </div>
                ))}
                <div className="border-t pt-2 text-right tabular">
                  {debt > 0.004 && doc.status !== "cancelled" ? <span className="font-semibold">Осталось оплатить: {formatMoney(debt)}</span> : <span className="text-success">Оплачен полностью</span>}
                </div>
              </CardContent>
            </Card>
          ) : null}
          {related.length ? (
            <Card className="gap-3">
              <CardHeader><CardTitle className="text-sm">На основании этого документа</CardTitle></CardHeader>
              <CardContent className="grid gap-1 text-sm">
                {related.map((r) => <Link key={r.id} href={`/billing/${r.id}`} className="hover:underline">{KIND_SHORT[r.kind]} № {r.number} от {formatDate(r.date)}</Link>)}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <Dialog open={sending} onOpenChange={setSending}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Отправить {KIND_SHORT[doc.kind].toLowerCase()}</DialogTitle><DialogDescription>PDF уже приложен к письму</DialogDescription></DialogHeader>
          <ComposeForm
            accounts={accounts}
            init={{ to: recipient.email, subject, text: body, clientId: doc.clientId, clientName, contactName: recipient.name, documents: doc.documentId ? [{ id: doc.documentId, name: fileName ?? `${doc.title}.pdf` }] : [] }}
            onSent={() => { setSending(false); if (doc.status === "draft") void setBillingStatus(doc.id, "sent").then(() => router.refresh()); }}
          />
        </DialogContent>
      </Dialog>

      <Dialog open={paying} onOpenChange={setPaying}>
        <DialogContent>
          <DialogHeader><DialogTitle>Записать оплату</DialogTitle><DialogDescription>Или загрузите банковскую выписку в «Финансы → Оплаты» — оплаты привяжутся сами</DialogDescription></DialogHeader>
          <form className="grid gap-3" action={(fd) => start(async () => {
            const r = await addPayment({ invoiceId: doc.id, amount: String(fd.get("amount")), date: String(fd.get("date")), purpose: String(fd.get("purpose") ?? "") || undefined });
            (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
            if (r.ok) { setPaying(false); router.refresh(); }
          })}>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field><FieldLabel htmlFor="pay-sum">Сумма, ₽</FieldLabel><Input id="pay-sum" name="amount" inputMode="decimal" defaultValue={debt > 0 ? debt.toFixed(2) : ""} required /></Field>
              <Field><FieldLabel htmlFor="pay-date">Дата</FieldLabel><Input id="pay-date" name="date" type="date" defaultValue={today()} required /></Field>
            </div>
            <Field><FieldLabel htmlFor="pay-purpose">Комментарий</FieldLabel><Input id="pay-purpose" name="purpose" /></Field>
            <Button type="submit" disabled={pending} className="w-fit">{pending ? <Loader2 className="animate-spin" /> : null}Записать</Button>
          </form>
        </DialogContent>
      </Dialog>

      {derive ? (
        <IssueDialog
          open onOpenChange={(o) => !o && setDerive(null)} kind={derive} clientId={doc.clientId} dealId={doc.dealId} basedOnId={doc.id}
          products={products} defaultVat={defaultVat} initialLines={doc.lines} title={`${KIND_LABELS[derive]} на основании ${KIND_SHORT[doc.kind]} № ${doc.number}`}
        />
      ) : null}
    </div>
  );
}
