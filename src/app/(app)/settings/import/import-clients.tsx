"use client";

import { useState, useTransition } from "react";
import { Download, FileUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { autoMap, CLIENT_FIELDS, parseCsv, type ClientField } from "@/lib/csv";
import { importClients } from "@/server/import";

const FIELD_LABELS: Record<ClientField, string> = {
  name: "Название", legalName: "Юр. название", inn: "ИНН", kpp: "КПП", ogrn: "ОГРН", phone: "Телефон", email: "Email",
  website: "Сайт", address: "Адрес", source: "Источник", tags: "Теги", description: "Описание",
};

export function ImportClients() {
  const [csv, setCsv] = useState<string | null>(null);
  const [rows, setRows] = useState<string[][]>([]);
  const [map, setMap] = useState<Record<number, ClientField | null>>({});
  const [result, setResult] = useState<{ created: number; skipped: number; errors: string[] } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Экспорт клиентов</CardTitle>
          <CardDescription>CSV для Excel и 1С: все клиенты с реквизитами, статусом и ответственным</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" asChild><a href="/api/clients/export" download><Download />Скачать CSV</a></Button>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Импорт клиентов</CardTitle>
          <CardDescription>CSV из Excel (Файл → Сохранить как → CSV). Колонки подберутся по названиям; дубликаты по ИНН или названию пропускаются.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <label className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted">
            <FileUp className="size-4" />Выбрать CSV-файл
            <input type="file" accept=".csv,text/csv" hidden data-testid="import-file" onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              const buf = await f.arrayBuffer();
              let text = new TextDecoder("utf-8").decode(buf);
              if (text.includes("�")) text = new TextDecoder("windows-1251").decode(buf);
              const r = parseCsv(text);
              setCsv(text); setRows(r); setMap(autoMap(r[0] ?? [])); setResult(null);
            }} />
          </label>
          {rows.length ? (
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/40">
                    {rows[0].map((h, i) => (
                      <th key={i} className="p-2 text-left align-top font-normal">
                        <div className="mb-1 text-xs text-muted-foreground">{h}</div>
                        <Select value={map[i] ?? "skip"} onValueChange={(v) => setMap({ ...map, [i]: v === "skip" ? null : (v as ClientField) })}>
                          <SelectTrigger size="sm" className="w-36" aria-label={`Колонка ${h}`}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="skip">— пропустить —</SelectItem>
                            {(Object.keys(CLIENT_FIELDS) as ClientField[]).map((f) => <SelectItem key={f} value={f}>{FIELD_LABELS[f]}</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(1, 6).map((r, i) => <tr key={i} className="border-b last:border-0">{r.map((c, j) => <td key={j} className="max-w-48 truncate p-2">{c}</td>)}</tr>)}
                </tbody>
              </table>
              <p className="p-2 text-xs text-muted-foreground">Строк с данными: {rows.length - 1}{rows.length > 6 ? " (показаны первые 5)" : ""}</p>
            </div>
          ) : null}
          {result ? (
            <div className="rounded-lg border bg-muted/40 p-3 text-sm" role="status">
              Создано: <b>{result.created}</b>, пропущено (дубликаты/пустые): {result.skipped}
              {result.errors.length ? <ul className="mt-1 list-disc pl-5 text-xs text-destructive">{result.errors.map((e) => <li key={e}>{e}</li>)}</ul> : null}
            </div>
          ) : null}
        </CardContent>
        <CardFooter className="mt-5 border-t pt-5">
          <Button disabled={!csv || pending} onClick={() => start(async () => {
            const r = await importClients(csv!, map);
            if (!r.ok) return void toast.error(r.error);
            setResult({ created: r.created ?? 0, skipped: r.skipped ?? 0, errors: r.errors ?? [] });
            toast.success(`Импортировано: ${r.created}`);
          })}>{pending ? <Loader2 className="animate-spin" /> : null}Импортировать</Button>
        </CardFooter>
      </Card>
    </div>
  );
}
