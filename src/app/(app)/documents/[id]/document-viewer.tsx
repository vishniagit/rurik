"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowLeft, CalendarPlus, Download, ExternalLink, RefreshCw, ScanText, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ClientPicker } from "@/components/crm/client-picker";
import { docIcon, formatSize } from "@/components/documents/doc-icon";
import { UploadButtons } from "@/components/documents/uploader";
import { formatDateTime } from "@/lib/format";
import { deleteDocument, reprocessDocument, sendDocumentToInbox, updateDocument } from "@/server/documents/actions";
import { importIcsDocument } from "@/server/calendar/actions";

type Doc = {
  id: string; title: string; mime: string; size: number; version: number; kind: string; hasPreview: boolean; textStatus: string; textContent: string | null;
  folderId: string | null; clientId: string | null; clientName: string | null; tags: string[]; pages: number | null; source: string; createdAt: string; authorName: string | null;
};

export function DocumentViewer({ doc, versions, folders, clients, links, contract, filing }: {
  contract: React.ReactNode; filing: React.ReactNode;
  doc: Doc; versions: { version: number; filename: string; size: number; createdAt: string; authorName: string | null }[];
  folders: { id: string; name: string }[]; clients: { id: string; name: string }[];
  links: { mail: { threadId: string; subject: string; from: string | null } | null; items: { id: string; title: string; status: string }[]; deal: { id: string; title: string } | null };
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [title, setTitle] = useState(doc.title);
  const file = `/api/documents/${doc.id}/file`;
  const save = (patch: Parameters<typeof updateDocument>[1]) =>
    start(async () => { const r = await updateDocument(doc.id, patch); if (!r.ok) toast.error(r.error); else router.refresh(); });
  const { Icon, tone, label } = docIcon(doc.mime, doc.title);

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      <Link href="/documents" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Документы</Link>
      <div className="flex flex-wrap items-center gap-3">
        <Icon className={`size-7 ${tone}`} />
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">{doc.title}</h1>
        {/\.ics$/i.test(doc.title) || doc.mime === "text/calendar" ? (
          <Button variant="outline" onClick={() => start(async () => { const r = await importIcsDocument(doc.id, doc.clientId); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}><CalendarPlus />В календарь</Button>
        ) : null}
        <Button variant="outline" onClick={() => start(async () => { const r = await sendDocumentToInbox(doc.id); if (r.ok && r.itemId) router.push(`/inbox/${r.itemId}`); else toast.error(r.error); })}><Sparkles />Разобрать</Button>
        <Button variant="outline" asChild><Link href={`/documents/register?file=${doc.id}`}>Согласование и оплата</Link></Button>
        <Button variant="outline" asChild><a href={`${file}?inline=1`} target="_blank" rel="noreferrer"><ExternalLink />Открыть</a></Button>
        <Button asChild><a href={file} download><Download />Скачать</a></Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <div className="min-h-[60vh] overflow-hidden rounded-2xl border bg-muted/30">
          <Preview doc={doc} file={file} />
        </div>
        <aside className="grid content-start gap-4">
          {filing}
          {contract}
          <Card>
            <CardHeader><CardTitle className="text-sm">Свойства</CardTitle></CardHeader>
            <CardContent className="grid gap-4">
              <Field>
                <FieldLabel htmlFor="doc-title">Название</FieldLabel>
                <Input id="doc-title" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== doc.title && save({ title })} />
              </Field>
              <ClientPicker optional options={clients} defaultValue={doc.clientId} label="Клиент" onChange={(id) => save({ clientId: id || null })} />
              <Field>
                <FieldLabel htmlFor="doc-folder">Папка</FieldLabel>
                <Select value={doc.folderId ?? "none"} onValueChange={(v) => save({ folderId: v === "none" ? null : v })}>
                  <SelectTrigger id="doc-folder" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Без папки</SelectItem>
                    {folders.map((f) => <SelectItem key={f.id} value={f.id}>{f.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="doc-tags">Теги</FieldLabel>
                <Input id="doc-tags" defaultValue={doc.tags.join(", ")} placeholder="договор, 2026" onBlur={(e) => save({ tags: e.target.value.split(",") })} />
              </Field>
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
                <dt className="text-muted-foreground">Тип</dt><dd>{label}</dd>
                <dt className="text-muted-foreground">Размер</dt><dd className="tabular">{formatSize(doc.size)}{doc.pages ? ` · ${doc.pages} стр.` : ""}</dd>
                <dt className="text-muted-foreground">Загружен</dt><dd>{formatDateTime(doc.createdAt)}{doc.authorName ? `, ${doc.authorName}` : ""}</dd>
                <dt className="text-muted-foreground">Источник</dt><dd>{{ upload: "загрузка", email: "почта", telegram: "Telegram" }[doc.source] ?? doc.source}</dd>
              </dl>
            </CardContent>
          </Card>
          {links.mail || links.items.length || links.deal || doc.clientId ? (
            <Card>
              <CardHeader><CardTitle className="text-sm">Связи</CardTitle></CardHeader>
              <CardContent className="grid gap-1.5 text-sm">
                {doc.clientId ? <Link href={`/clients/${doc.clientId}`} className="truncate text-primary hover:underline">Клиент: {doc.clientName}</Link> : null}
                {links.deal ? <Link href={`/deals/${links.deal.id}`} className="truncate text-primary hover:underline">Сделка: {links.deal.title}</Link> : null}
                {links.mail ? <Link href={`/mail/${links.mail.threadId}`} className="truncate text-primary hover:underline">Из письма: {links.mail.subject || "(без темы)"}{links.mail.from ? ` — ${links.mail.from}` : ""}</Link> : null}
                {links.items.map((i) => <Link key={i.id} href={`/inbox/${i.id}`} className="truncate text-primary hover:underline">Разбор: {i.title}</Link>)}
              </CardContent>
            </Card>
          ) : null}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="text-sm">Версии</CardTitle>
              <UploadButtons compact target={{ documentId: doc.id }} label="Новая версия" /></CardHeader>
            <CardContent className="grid gap-1">
              {versions.map((v) => (
                <a key={v.version} href={`${file}?v=${v.version}`} className="-mx-2 flex items-center gap-2 rounded-lg p-2 text-sm hover:bg-muted/60">
                  <span className="rounded-md bg-muted px-1.5 text-xs tabular">v{v.version}</span>
                  <span className="min-w-0 flex-1 truncate">{v.filename}</span>
                  <span className="text-xs text-muted-foreground">{formatSize(v.size)}</span>
                </a>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="flex flex-row items-center justify-between"><CardTitle className="flex items-center gap-2 text-sm"><ScanText className="size-4" />Текст документа</CardTitle>
              <Button variant="ghost" size="icon-sm" aria-label="Распознать заново" onClick={() => start(async () => {
                try {
                  const r = await reprocessDocument(doc.id);
                  if (r.ok) toast.success(r.message);
                  else toast.error(r.error);
                } catch { toast.error("Не удалось повторить распознавание"); }
              })}><RefreshCw /></Button></CardHeader>
            <CardContent>
              {doc.textStatus === "pending" ? <p className="text-sm text-muted-foreground">Распознаётся… обновите страницу через минуту.</p>
                : doc.textContent ? (
                  <details>
                    <summary className="cursor-pointer text-sm text-muted-foreground">{doc.textContent.length.toLocaleString("ru-RU")} символов — показать</summary>
                    <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-muted/50 p-2 text-xs whitespace-pre-wrap">{doc.textContent.slice(0, 20000)}</pre>
                  </details>
                ) : <p className="text-sm text-muted-foreground">{doc.textStatus === "failed" ? "Не удалось извлечь текст." : "Текста нет."}</p>}
            </CardContent>
          </Card>
          <Button variant="ghost" className="w-fit text-destructive" onClick={() => confirm(`Удалить «${doc.title}»?`) && start(async () => { await deleteDocument(doc.id); router.push("/documents"); })}>
            <Trash2 />Удалить документ
          </Button>
        </aside>
      </div>
    </div>
  );
}

function Preview({ doc, file }: { doc: Doc; file: string }) {
  const inline = `${file}?inline=1&v=${doc.version}`;
  if (doc.kind === "pdf") return <iframe title={doc.title} src={inline} className="h-[75vh] w-full" />;
  if (doc.kind === "office" && doc.hasPreview) return <iframe title={doc.title} src={`/api/documents/${doc.id}/preview`} className="h-[75vh] w-full" />;
  // eslint-disable-next-line @next/next/no-img-element
  if (doc.kind === "image") return <img src={inline} alt={doc.title} className="mx-auto max-h-[75vh] object-contain" />;
  if (doc.kind === "video") return <video src={inline} controls className="max-h-[75vh] w-full bg-black" />;
  if (doc.kind === "audio") return <div className="flex h-full min-h-60 items-center justify-center p-6"><audio src={inline} controls className="w-full max-w-md" /></div>;
  if (doc.kind === "text" && doc.textContent) return <pre className="h-[75vh] overflow-auto p-4 text-sm whitespace-pre-wrap">{doc.textContent}</pre>;
  const { Icon, tone } = docIcon(doc.mime, doc.title);
  return (
    <div className="flex h-full min-h-60 flex-col items-center justify-center gap-3 p-6 text-center text-sm text-muted-foreground">
      <Icon className={`size-14 ${tone}`} strokeWidth={1.25} />
      {doc.kind === "office" ? "Готовим предпросмотр… обновите страницу через минуту." : "Предпросмотр для этого типа недоступен — скачайте файл."}
    </div>
  );
}
