"use client";

import { useState, useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { saveMailSettings, syncMailNow } from "@/server/mail/actions";

export function MailGlobalSettings({ settings }: { settings: { syncIntervalMin: number; loadRemoteImages: boolean; autoLinkClients: boolean } }) {
  const [remote, setRemote] = useState(settings.loadRemoteImages);
  const [link, setLink] = useState(settings.autoLinkClients);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  return (
    <Card>
      <form onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("loadRemoteImages", String(remote));
        fd.set("autoLinkClients", String(link));
        start(async () => {
          const r = await saveMailSettings(fd);
          setErrors(r.fieldErrors ?? {});
          if (r.ok) toast.success(r.message ?? "Сохранено"); else if (r.error) toast.error(r.error);
        });
      }}>
        <CardHeader>
          <CardTitle>Общие настройки почты</CardTitle>
          <CardDescription>Как часто проверять ящики и как показывать письма</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="syncIntervalMin">Проверять новые письма каждые, минут</FieldLabel>
              <Input id="syncIntervalMin" name="syncIntervalMin" type="number" min={1} max={120} defaultValue={settings.syncIntervalMin} className="max-w-32" aria-invalid={!!errors.syncIntervalMin} />
              {errors.syncIntervalMin ? <FieldError>{errors.syncIntervalMin}</FieldError> : null}
            </Field>
            <Field orientation="horizontal">
              <Switch id="autoLink" checked={link} onCheckedChange={setLink} />
              <div>
                <FieldLabel htmlFor="autoLink">Привязывать письма к клиентам автоматически</FieldLabel>
                <FieldDescription>По email контакта, email клиента или корпоративному домену (gmail, yandex и т. п. не учитываются).</FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal">
              <Switch id="remoteImages" checked={remote} onCheckedChange={setRemote} />
              <div>
                <FieldLabel htmlFor="remoteImages">Сразу показывать картинки из интернета</FieldLabel>
                <FieldDescription>Иначе — по кнопке в письме. Внешние картинки сообщают отправителю, что письмо открыто.</FieldDescription>
              </div>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить</Button>
          <Button type="button" variant="outline" onClick={() => start(async () => { const r = await syncMailNow(); toast.success(r.message ?? ""); })}><RefreshCw />Проверить почту сейчас</Button>
        </CardFooter>
      </form>
    </Card>
  );
}
