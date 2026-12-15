"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { Bot, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { formatDateTime } from "@/lib/format";
import { saveTelegramSettings } from "@/server/telegram/actions";

type S = { manualGroupIds: string[]; groupReaders: Record<string,string[]>; groupVoice:boolean; intakeEnabled: boolean; intakeGroupIds: string[]; transcribeVoice: boolean; voiceCommands: boolean; webLogin: boolean; whisperModel: "base" | "small" | "medium"; whisperDevice: "cpu" | "gpu" };
const MODEL_LABEL = { base: "Быстрая (base) — качество ниже", small: "Сбалансированная (small) — рекомендуется", medium: "Точная (medium) — медленнее" };

export function TelegramSettingsForm({ people, settings, bot, whisperBinary, models, linked, gpuAvailable }: {
  people: {id:string;name:string}[]; settings: S; gpuAvailable: boolean; bot: string | null; whisperBinary: boolean; models: { id: S["whisperModel"]; installed: boolean }[];
  linked: { name: string; username: string | null; linkedAt: string }[];
}) {
  const { intakeGroupIds, ...behaviour } = settings;
  const [v, setV] = useState(behaviour);
  const [groupIds, setGroupIds] = useState(intakeGroupIds.join("\n"));
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-4">
      {!bot ? (
        <div className="rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm">Сначала добавьте токен бота в <Link href="/settings/integrations" className="font-medium underline">Подключения</Link>.</div>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Bot className="size-5" />Бот {bot ? `@${bot}` : ""}</CardTitle>
          <CardDescription>Какие сообщения бот добавляет во «Входящие»</CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field orientation="horizontal">
              <Switch id="tg-intake" checked={v.intakeEnabled} onCheckedChange={(x) => setV({ ...v, intakeEnabled: x })} />
              <div>
                <FieldLabel htmlFor="tg-intake">Принимать сообщения, фото и файлы во «Входящие»</FieldLabel>
                <FieldDescription>Сотрудник пишет боту о клиенте — Рюрик разбирает и раскладывает по карточкам.</FieldDescription>
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="tg-group-ids">Группы для сбора сообщений</FieldLabel>
              <div className="flex flex-wrap gap-3 text-sm font-medium text-primary">
                {bot && <a href={`https://t.me/${bot}?startgroup=ryurik`} target="_blank" rel="noopener noreferrer">Добавить бота в группу</a>}
                <Link href="/inbox/groups">Открыть переписку</Link>
              </div>
              <Textarea id="tg-group-ids" className="max-w-sm" rows={3} value={groupIds} maxLength={1000}
                aria-describedby="tg-group-help" onChange={(e) => setGroupIds(e.target.value)} />
              <FieldDescription id="tg-group-help">
                Добавьте бота в группу. С привязанного аккаунта администратора отправьте в группе
                {" "}<code>{bot ? `/chatid@${bot}` : "/chatid"}</code>{" "}
                и вставьте полученный ID со знаком минус, по одному на строку. В BotFather отключите Privacy Mode
                и заново добавьте бота либо назначьте его администратором группы.
                После сохранения Рюрик собирает новые сообщения и подписи к файлам целиком, даже без упоминания бота.
                Команды пропускаются. Предупредите участников о сборе. Старую историю Telegram не передаёт.
                Переписка видна администраторам и выбранным сотрудникам. Пустой список отключает сбор.
              </FieldDescription>
            </Field>
            {[...new Set(groupIds.split(/[\s,]+/).filter(id=>/^-[1-9]\d{0,15}$/.test(id)))].map(id=>{
              const selected=v.groupReaders[id]??[];
              const manual=v.manualGroupIds.includes(id);
              return <div key={id} className="grid gap-3 rounded-xl border p-3">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={manual} onChange={e=>setV({...v,manualGroupIds:e.target.checked?[...v.manualGroupIds,id]:v.manualGroupIds.filter(x=>x!==id)})}/>
                  Сохранять без автоматического ИИ-разбора · {id}
                </label>
                <p className="text-xs text-muted-foreground">{manual ? "Текст останется во входящих. ИИ-разбор можно запустить вручную." : "При включённом ИИ новые сообщения будут передаваться Claude. Предложения требуют подтверждения."}</p>
                <details><summary className="cursor-pointer">Доступ к группе {id} · выбрано {selected.length}</summary>
                <div className="grid gap-2 py-2">{people.map(u=><label key={u.id} className="flex items-center gap-2">
                  <input type="checkbox" checked={selected.includes(u.id)} onChange={e=>setV({...v,groupReaders:{...v.groupReaders,[id]:e.target.checked?[...selected,u.id]:selected.filter(x=>x!==u.id)}})}/>{u.name}
                </label>)}</div></details></div>;
            })}
            <Field orientation="horizontal">
              <Switch id="tg-group-voice" checked={v.groupVoice} onCheckedChange={x=>setV({...v,groupVoice:x})}/>
              <div><FieldLabel htmlFor="tg-group-voice">Разбирать голосовые из разрешённых групп</FieldLabel>
              <FieldDescription>До 3 минут и 9 МБ. Нужна расшифровка речи. В ИИ передаётся только текст, если включён разбор.</FieldDescription></div>
            </Field>
            <Field orientation="horizontal">
              <Switch id="tg-voice" checked={v.transcribeVoice} onCheckedChange={(x) => setV({ ...v, transcribeVoice: x })} />
              <div>
                <FieldLabel htmlFor="tg-voice">Расшифровывать голосовые сообщения</FieldLabel>
                <FieldDescription>
                  Речь распознаётся прямо на CompDeb (whisper.cpp), никуда не отправляется.
                  {whisperBinary ? "" : " Модуль распознавания не установлен."}
                </FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal">
              <Switch id="tg-login" checked={v.webLogin} onCheckedChange={(x) => setV({ ...v, webLogin: x })} />
              <div>
                <FieldLabel htmlFor="tg-login">Вход через Telegram</FieldLabel>
                <FieldDescription>На странице входа появится кнопка: сотрудник подтверждает вход в боте, выбирая число с экрана. Двухфакторный код спрашивается так же, как при входе по паролю.</FieldDescription>
              </div>
            </Field>
            <Field orientation="horizontal">
              <Switch id="tg-commands" checked={v.voiceCommands} onCheckedChange={(x) => setV({ ...v, voiceCommands: x })} disabled={!v.transcribeVoice} />
              <div>
                <FieldLabel htmlFor="tg-commands">Голосовое управление</FieldLabel>
                <FieldDescription>Своё голосовое боту — это команда: задача, консультация, заметка, карточка клиента, долги, вопрос. Перед записью бот переспрашивает. Пересланные голосовые уходят во «Входящие».</FieldDescription>
              </div>
            </Field>
            <Field>
              <FieldLabel htmlFor="tg-model">Модель распознавания</FieldLabel>
              <Select value={v.whisperModel} onValueChange={(x) => setV({ ...v, whisperModel: x as S["whisperModel"] })}>
                <SelectTrigger id="tg-model" className="max-w-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {models.map((m) => <SelectItem key={m.id} value={m.id} disabled={!m.installed}>{MODEL_LABEL[m.id]}{m.installed ? "" : " — не загружена"}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="tg-device">Чем распознавать</FieldLabel>
              <Select value={v.whisperDevice} onValueChange={(x) => setV({ ...v, whisperDevice: x as S["whisperDevice"] })}>
                <SelectTrigger id="tg-device" className="max-w-sm"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="cpu">Процессор, 12 ядер — быстрее (≈3 с на 15 с речи)</SelectItem>
                  <SelectItem value="gpu" disabled={!gpuAvailable}>Видеокарта Intel UHD (Vulkan) — медленнее (≈9 с)</SelectItem>
                </SelectContent>
              </Select>
              <FieldDescription>Замер на CompDeb 29.11: встроенная графика втрое медленнее процессора, поэтому по умолчанию — процессор.</FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
        <CardFooter className="mt-5 border-t pt-5">
          <Button disabled={pending} onClick={() => start(async () => {
            const ids=groupIds.split(/[\s,]+/).filter(Boolean);
            const r = await saveTelegramSettings({ ...v, intakeGroupIds:ids, manualGroupIds:v.manualGroupIds.filter(id=>ids.includes(id)), groupReaders:Object.fromEntries(ids.map(id=>[id,v.groupReaders[id]??[]])) });
            (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
          })}>
            {pending ? <Loader2 className="animate-spin" /> : null}Сохранить
          </Button>
        </CardFooter>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Подключённые сотрудники</CardTitle>
          <CardDescription>Каждый подключает себя сам в Профиле</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-1 text-sm">
          {linked.length === 0 ? <p className="text-muted-foreground">Пока никто не подключил Telegram.</p> : linked.map((l) => (
            <div key={l.name + l.linkedAt} className="flex items-center justify-between gap-2 py-1">
              <span>{l.name}{l.username ? <span className="text-muted-foreground"> · @{l.username}</span> : null}</span>
              <span className="text-xs text-muted-foreground">{formatDateTime(l.linkedAt)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
