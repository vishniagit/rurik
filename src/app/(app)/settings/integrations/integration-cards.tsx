"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useFormAction } from "@/hooks/use-form-action";
import { Bot, Building2, ExternalLink, MessagesSquare, Globe, Loader2, Lock, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { removeDadata, saveDadata } from "@/server/dadata-actions";
import { removeClientBot, saveClientBot } from "@/server/clientbot/actions";
import { Textarea } from "@/components/ui/textarea";
import { StatusBadge, StatusLine, Steps, type Status } from "@/components/app/status-badge";
import {
  checkDomainHttps, removeAiKey, removeTelegram, saveAi, saveDomain, saveTelegram, switchToHttps, type IntegrationResult,
} from "./actions";

function CardHead({ icon: Icon, title, description, status, configured }: {
  icon: React.ElementType; title: string; description: string; status: Status; configured: boolean;
}) {
  return (
    <CardHeader className="flex flex-row items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle>{title}</CardTitle>
          <StatusBadge status={status} configured={configured} />
        </div>
        <CardDescription className="mt-1">{description}</CardDescription>
      </div>
    </CardHeader>
  );
}

function SecretInput({ id, name, masked, placeholder, invalid, label }: {
  id: string; name: string; masked: string | null; placeholder: string; invalid: boolean; label: string;
}) {
  return (
    <>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <Lock className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id={id} name={name} type="password" autoComplete="off" spellCheck={false}
          className="pl-8 font-mono"
          placeholder={masked ? `Сохранён ${masked} — оставьте пустым, чтобы не менять` : placeholder}
          aria-invalid={invalid}
        />
      </div>
    </>
  );
}

function useResult(action: (prev: unknown, form: FormData) => Promise<IntegrationResult>) {
  return useFormAction<IntegrationResult>(async (prev, form) => {
    const r = await action(prev, form);
    if (r.status) (r.ok ? toast.success : toast.error)(r.ok ? "Подключение работает" : "Проверка не прошла");
    return r;
  });
}

function RemoveButton({ label, onRemove }: { label: string; onRemove: () => Promise<IntegrationResult> }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button" variant="ghost" disabled={pending}
      onClick={() => {
        if (!confirm(`${label}?`)) return;
        start(async () => {
          const r = await onRemove();
          if (r.message) toast.success(r.message);
        });
      }}
    >
      <Trash2 />
      {label}
    </Button>
  );
}

// ---------------- Claude ----------------
export function AiCard({ models, model, proxyUrl, maskedKey, status }: {
  models: { id: string; label: string }[]; model: string; proxyUrl: string; maskedKey: string | null; status: Status;
}) {
  const [state, action, pending] = useResult(saveAi);
  const err = state?.fieldErrors;
  const shown = state?.status ?? status;
  return (
    <Card>
      <CardHead icon={Sparkles} title="Claude (AI)" configured={!!maskedKey} status={shown}
        description="Разбирает входящие письма и сообщения: находит клиента, предлагает задачи, события и документы." />
      <form onSubmit={action}>
        <CardContent className="grid gap-5">
          <Steps>
            <li>Откройте <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com → API Keys</a> и создайте ключ (Create Key).</li>
            <li>В разделе <b>Billing</b> пополните баланс — без него ключ не работает.</li>
            <li>Вставьте ключ ниже и нажмите <b>«Сохранить и проверить»</b>. Проверка не тратит токены.</li>
          </Steps>
          <FieldGroup>
            <Field>
              <SecretInput id="ai-key" name="apiKey" label="API-ключ" masked={maskedKey} placeholder="sk-ant-…" invalid={!!err?.apiKey} />
              {err?.apiKey ? <FieldError>{err.apiKey}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="ai-model">Модель</FieldLabel>
              <Select name="model" defaultValue={model}>
                <SelectTrigger id="ai-model" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {models.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="ai-proxy">Прокси (необязательно)</FieldLabel>
              <Input id="ai-proxy" name="proxyUrl" defaultValue={proxyUrl} placeholder="http://user:pass@host:port" aria-invalid={!!err?.proxyUrl} />
              <FieldDescription>Нужен, только если Anthropic отвечает «доступ запрещён» из-за региона.</FieldDescription>
              {err?.proxyUrl ? <FieldError>{err.proxyUrl}</FieldError> : null}
            </Field>
          </FieldGroup>
          <StatusLine status={shown} />
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить и проверить</Button>
          {maskedKey ? <RemoveButton label="Удалить ключ" onRemove={removeAiKey} /> : null}
        </CardFooter>
      </form>
    </Card>
  );
}

// ---------------- Telegram ----------------
export function TelegramCard({ proxyUrl, maskedToken, botUsername, status }: {
  proxyUrl: string; maskedToken: string | null; botUsername: string | null; status: Status;
}) {
  const [state, action, pending] = useResult(saveTelegram);
  const err = state?.fieldErrors;
  const shown = state?.status ?? status;
  return (
    <Card id="telegram-team" className="scroll-mt-24">
      <CardHead icon={Bot} title="Telegram-бот" configured={!!maskedToken} status={shown}
        description="Для сотрудников. Задачи, уведомления и сбор сообщений из выбранных групп." />
      <form onSubmit={action}>
        <CardContent className="grid gap-5">
          <Steps>
            <li>В <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> откройте <b>/mybots</b> и выберите бота сотрудников. Создать нового можно командой <b>/newbot</b>.</li>
            <li>Скопируйте API Token в поле ниже и нажмите «Сохранить и проверить». При ошибке прежнее подключение сохранится.</li>
          </Steps>
          <FieldGroup>
            <Field>
              <SecretInput id="tg-token" name="token" label="Токен бота" masked={maskedToken} placeholder="123456789:AA…" invalid={!!err?.token} />
              {err?.token ? <FieldError>{err.token}</FieldError> : null}
            </Field>
            <Field>
              <FieldLabel htmlFor="tg-proxy">Прокси (необязательно)</FieldLabel>
              <Input id="tg-proxy" name="proxyUrl" defaultValue={proxyUrl} placeholder="http://user:pass@host:port" aria-invalid={!!err?.proxyUrl} />
              <FieldDescription>Если api.telegram.org недоступен напрямую.</FieldDescription>
              {err?.proxyUrl ? <FieldError>{err.proxyUrl}</FieldError> : null}
            </Field>
          </FieldGroup>
          <StatusLine status={shown} />
          {botUsername ? (
            <p className="text-sm text-muted-foreground">
              Каждый сотрудник подключает Telegram <Link href="/settings" className="underline">в своём профиле</Link>.
              {" "}Администратор выбирает <Link href="/settings/telegram" className="underline">группы и права на переписку</Link>.
              {" "}Проверить задачи можно командой <code>/today</code>.
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить и проверить</Button>
          {botUsername ? (
            <Button asChild variant="outline">
              <a href={`https://t.me/${botUsername}`} target="_blank" rel="noreferrer"><ExternalLink />@{botUsername}</a>
            </Button>
          ) : null}
          {maskedToken ? <RemoveButton label="Отключить бота" onRemove={removeTelegram} /> : null}
        </CardFooter>
      </form>
    </Card>
  );
}

// ---------------- Domain ----------------
export function DomainCard({ domain, targetIp, maskedToken, status, applied, httpsActive }: {
  domain: string; targetIp: string; maskedToken: string | null; status: Status; applied: boolean; httpsActive: boolean;
}) {
  const [state, action, pending] = useResult(saveDomain);
  const [busy, start] = useTransition();
  const err = state?.fieldErrors;
  const shown = state?.status ?? status;

  const runCheck = () =>
    start(async () => {
      const r = await checkDomainHttps();
      if (r.error) toast.error(r.error);
      else (r.ok ? toast.success : toast.error)(r.status?.message ?? "");
    });
  const runSwitch = () =>
    start(async () => {
      const r = await switchToHttps();
      if (!r.ok) {
        toast.error(r.error ?? "Не удалось");
        return;
      }
      toast.success(r.message ?? "");
      setTimeout(() => window.location.assign(`https://${domain}/settings/integrations`), 6000);
    });

  return (
    <Card>
      <CardHead icon={Globe} title="Домен и HTTPS" configured={!!maskedToken && !!domain} status={shown}
        description="Нужен, чтобы установить Рюрик на телефон как приложение и получать push-уведомления. Адрес работает только в VPN." />
      <form onSubmit={action}>
        <CardContent className="grid gap-5">
          <Steps>
            <li>Домен должен обслуживаться в Cloudflare (например, <b>planner-rm.ru</b>).</li>
            <li>
              В Cloudflare: <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noreferrer">My Profile → API Tokens</a> → Create Token → шаблон <b>«Edit zone DNS»</b>.
              Добавьте право <b>Zone → Zone → Read</b>, в Zone Resources выберите свой домен.
            </li>
            <li>Впишите адрес для Рюрика (например, <b>ryurik.planner-rm.ru</b>) и токен. Мы создадим запись {domain || "адрес"} → {targetIp} без проксирования и выпустим сертификат.</li>
            <li>Когда «Проверить HTTPS» покажет, что всё работает, нажмите <b>«Перейти на HTTPS»</b>.</li>
          </Steps>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="dom-domain">Адрес Рюрика</FieldLabel>
              <Input id="dom-domain" name="domain" defaultValue={domain} placeholder="ryurik.planner-rm.ru" autoComplete="off" spellCheck={false} aria-invalid={!!err?.domain} />
              {err?.domain ? <FieldError>{err.domain}</FieldError> : null}
            </Field>
            <Field>
              <SecretInput id="dom-token" name="cloudflareToken" label="API-токен Cloudflare" masked={maskedToken} placeholder="токен с правами DNS: Edit" invalid={!!err?.cloudflareToken} />
              {err?.cloudflareToken ? <FieldError>{err.cloudflareToken}</FieldError> : null}
            </Field>
          </FieldGroup>
          <StatusLine status={shown} />
          {httpsActive ? <p className="text-sm text-success">Рюрик работает по адресу https://{domain}</p> : null}
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending || busy}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить и настроить</Button>
          {applied ? <Button type="button" variant="outline" disabled={busy} onClick={runCheck}>Проверить HTTPS</Button> : null}
          {applied && !httpsActive ? <Button type="button" variant="outline" disabled={busy} onClick={runSwitch}>Перейти на HTTPS</Button> : null}
        </CardFooter>
      </form>
    </Card>
  );
}

// ---------------- DaData ----------------
export function DadataCard({ maskedKey, autoEnrich, status }: { maskedKey: string | null; autoEnrich: boolean; status: Status }) {
  const [state, action, pending] = useResult(saveDadata as unknown as (prev: unknown, form: FormData) => Promise<IntegrationResult>);
  const err = state?.fieldErrors;
  const shown = state?.status ?? status;
  return (
    <Card>
      <CardHead icon={Building2} title="Реквизиты по ИНН (DaData)" configured={!!maskedKey} status={shown}
        description="По ИНН заполняет название, КПП, ОГРН, адрес и директора; раз в месяц проверяет, не ликвидирован ли клиент." />
      <form onSubmit={action}>
        <CardContent className="grid gap-5">
          <Steps>
            <li>Зарегистрируйтесь на <a href="https://dadata.ru/profile/#info" target="_blank" rel="noreferrer">dadata.ru</a> — бесплатного тарифа хватает (10 000 запросов в день).</li>
            <li>В личном кабинете скопируйте <b>API-ключ</b> (не «секретный ключ»).</li>
            <li>Вставьте ключ ниже и нажмите «Сохранить и проверить».</li>
          </Steps>
          <FieldGroup>
            <Field>
              <SecretInput id="dd-key" name="apiKey" label="Ключ DaData" masked={maskedKey} placeholder="40 символов" invalid={!!err?.apiKey} />
              {err?.apiKey ? <FieldError>{err.apiKey}</FieldError> : null}
            </Field>
            <Field orientation="horizontal">
              <Switch id="dd-auto" name="autoEnrich" defaultChecked={autoEnrich} />
              <div>
                <FieldLabel htmlFor="dd-auto">Дополнять новых клиентов автоматически</FieldLabel>
                <FieldDescription>Когда клиента создаёт разбор входящих и в письме есть ИНН.</FieldDescription>
              </div>
            </Field>
          </FieldGroup>
          <StatusLine status={shown} />
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить и проверить</Button>
          {maskedKey ? <RemoveButton label="Удалить ключ" onRemove={removeDadata as unknown as () => Promise<IntegrationResult>} /> : null}
        </CardFooter>
      </form>
    </Card>
  );
}

// ---------------- Client bot ----------------
export function ClientBotCard({ maskedToken, botUsername, status, value }: {
  maskedToken: string | null; botUsername: string | null; status: Status; value: { enabled: boolean; askPhone: boolean; greeting: string; offHoursReply: string };
}) {
  const [state, action, pending] = useResult(saveClientBot as unknown as (prev: unknown, form: FormData) => Promise<IntegrationResult>);
  const err = state?.fieldErrors;
  const shown = state?.status ?? status;
  return (
    <Card>
      <CardHead icon={MessagesSquare} title="Бот для клиентов" configured={!!maskedToken} status={shown}
        description="Отдельный бот компании: клиенты пишут ему в Telegram, переписка появляется в «Чатах» и в карточке клиента, менеджеры отвечают из Рюрика." />
      <form onSubmit={action}>
        <CardContent className="grid gap-5">
          <Steps>
            <li>Создайте в <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> <b>второго</b> бота (не того, что для команды), например «Компания — поддержка».</li>
            <li>Вставьте его токен ниже. Ссылку на бота можно разместить на сайте, в подписи писем и в счетах.</li>
          </Steps>
          <FieldGroup>
            <Field>
              <SecretInput id="cb-token" name="token" label="Токен (бот для клиентов)" masked={maskedToken} placeholder="123456789:AA…" invalid={!!err?.token} />
              {err?.token ? <FieldError>{err.token}</FieldError> : null}
            </Field>
            <Field orientation="horizontal"><Switch id="cb-on" name="enabled" defaultChecked={value.enabled} /><FieldLabel htmlFor="cb-on">Бот работает</FieldLabel></Field>
            <Field orientation="horizontal">
              <Switch id="cb-phone" name="askPhone" defaultChecked={value.askPhone} />
              <div><FieldLabel htmlFor="cb-phone">Просить номер телефона</FieldLabel><FieldDescription>По номеру Рюрик сам найдёт клиента в базе.</FieldDescription></div>
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-greet">Приветствие</FieldLabel>
              <Textarea id="cb-greet" name="greeting" rows={2} defaultValue={value.greeting} />
            </Field>
            <Field>
              <FieldLabel htmlFor="cb-off">Ответ в нерабочее время (необязательно)</FieldLabel>
              <Textarea id="cb-off" name="offHoursReply" rows={2} defaultValue={value.offHoursReply} placeholder="Спасибо! Ответим в рабочее время: пн–пт, 9:00–19:00." />
              <FieldDescription>Отправляется на сообщения вне 9:00–19:00 по будням (Москва).</FieldDescription>
            </Field>
          </FieldGroup>
          <StatusLine status={shown} />
        </CardContent>
        <CardFooter className="mt-5 flex flex-wrap gap-2 border-t pt-5">
          <Button type="submit" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}Сохранить и проверить</Button>
          {botUsername ? <Button asChild variant="outline"><a href={`https://t.me/${botUsername}`} target="_blank" rel="noreferrer"><ExternalLink />@{botUsername}</a></Button> : null}
          {maskedToken ? <RemoveButton label="Отключить бота" onRemove={removeClientBot as unknown as () => Promise<IntegrationResult>} /> : null}
        </CardFooter>
      </form>
    </Card>
  );
}
