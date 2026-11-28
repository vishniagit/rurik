"use client";

import { useState, useTransition } from "react";
import { HardDrive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { formatSize } from "@/components/documents/doc-icon";
import { saveDocumentSettings } from "@/server/documents/actions";

export function DocumentSettingsForm({ settings, stats }: {
  settings: { maxUploadMb: number; ocrEnabled: boolean; ocrLangs: string };
  stats: { files: number; bytes: number; dir: string; free: number | null; total: number | null };
}) {
  const [ocr, setOcr] = useState(settings.ocrEnabled);
  const [langs, setLangs] = useState(settings.ocrLangs);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  const used = stats.total && stats.free !== null ? (stats.total - stats.free) / stats.total : null;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><HardDrive className="size-5" />Хранилище</CardTitle>
          <CardDescription>Файлы лежат на CompDeb в {stats.dir}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <div>{stats.files} {stats.files === 1 ? "файл" : "файлов"} (с версиями) · {formatSize(stats.bytes)}</div>
          {used !== null ? (
            <div className="grid gap-1.5">
              <div className="h-2 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{ width: `${Math.round(used * 100)}%` }} /></div>
              <div className="text-xs text-muted-foreground">Свободно на диске: {formatSize(stats.free!)} из {formatSize(stats.total!)}</div>
            </div>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <form onSubmit={(e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          fd.set("ocrEnabled", String(ocr));
          fd.set("ocrLangs", langs);
          start(async () => {
            const r = await saveDocumentSettings(fd);
            setErrors(r.fieldErrors ?? {});
            if (r.ok) toast.success(r.message ?? "Сохранено"); else if (r.error) toast.error(r.error);
          });
        }}>
          <CardHeader>
            <CardTitle>Загрузка и распознавание</CardTitle>
            <CardDescription>Текст из PDF, офисных файлов и сканов попадает в поиск и в AI-разбор</CardDescription>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="maxUploadMb">Максимальный размер файла, МБ</FieldLabel>
                <Input id="maxUploadMb" name="maxUploadMb" type="number" min={1} max={4096} defaultValue={settings.maxUploadMb} className="max-w-40" aria-invalid={!!errors.maxUploadMb} />
                {errors.maxUploadMb ? <FieldError>{errors.maxUploadMb}</FieldError> : null}
              </Field>
              <Field orientation="horizontal">
                <Switch id="ocrEnabled" checked={ocr} onCheckedChange={setOcr} />
                <FieldLabel htmlFor="ocrEnabled">Распознавать текст на сканах и фото (OCR)</FieldLabel>
              </Field>
              <Field>
                <FieldLabel htmlFor="ocrLangs">Языки распознавания</FieldLabel>
                <Select value={langs} onValueChange={setLangs} disabled={!ocr}>
                  <SelectTrigger id="ocrLangs" className="max-w-60"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="rus+eng">Русский и английский</SelectItem>
                    <SelectItem value="rus">Только русский</SelectItem>
                    <SelectItem value="eng">Только английский</SelectItem>
                  </SelectContent>
                </Select>
                <FieldDescription>Распознавание идёт в фоне на CompDeb, обычно до минуты на документ.</FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
          <CardFooter className="mt-5 border-t pt-5">
            <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
          </CardFooter>
        </form>
      </Card>
    </div>
  );
}
