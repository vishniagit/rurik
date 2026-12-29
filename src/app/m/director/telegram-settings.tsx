"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Send } from "lucide-react";
import type { botState } from "@/server/director-telegram/config";
import "./telegram-settings.css";

type Status = ReturnType<typeof botState>;
type Result = {bot?: Status; code?:string; verified?:boolean; error?:string};
type Action = "connect" | "renew" | "test" | "unlink" | "group" | "disconnect";

export function TelegramSettings() {
  const [status,setStatus] = useState<Status>();
  const [link,setLink] = useState<{expires:string; url:string}>();
  const [busy,setBusy] = useState<Action>();
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [editing,setEditing] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const [leaving,setLeaving] = useState<string>();
  const sequence = useRef(0);
  const revision = status?.revision ?? null;
  const load = useCallback(async (op?:Action, detail?:{token?:string; account?:string; group?:string; read?:boolean}) => {
    const request = ++sequence.current;
    if (op) {
      setBusy(op);
      setNotice("");
      setError("");
    }
    try {
      const response = await fetch("/api/director/telegram", {
        method: op ? "POST" : "GET",
        headers: op ? {"Content-Type":"application/json"} : undefined,
        body: op ? JSON.stringify({op,...detail,revision}) : undefined,
        redirect:"error", cache:"no-store", signal:AbortSignal.timeout(24000),
      });
      const result:Result = await response.json();
      if (sequence.current !== request) return;
      if (!response.ok) {
        setError(result.error || "Не удалось обновить настройки Telegram.");
        return;
      }
      setError("");
      if (result.verified) setNotice("Telegram подтвердил токен.");
      const bot = result.bot;
      if (!bot) return;
      setStatus(bot);
      if (bot.state!=="off" && bot.state!=="other" && bot.pairingExpiresAt && bot.botUsername && result.code)
        setLink({expires:bot.pairingExpiresAt,url:"https://t.me/"+bot.botUsername+"?start="+result.code});
      if (op) {
        setEditing(false);
        setConfirm(false);
        setLeaving(undefined);
        if (op==="unlink") setNotice("Аккаунт отключён. Остальные аккаунты работают как прежде.");
        if (op==="disconnect") setNotice("Бот отключён. Токен и все привязки удалены из этой установки.");
      }
    } catch {
      if (sequence.current === request) setError("Нет ответа от кабинета. Проверьте соединение и обновите состояние.");
    } finally {
      if (op && sequence.current === request) setBusy(undefined);
    }
  },[revision]);

  const mode=status?.state;
  const mine = status && status.state!=="off" && status.state!=="other" ? status : undefined;
  // The code is shown once, to the page that asked for it. Another page or a used link has a different expiry.
  const invite = link && mine?.pairingExpiresAt===link.expires ? link : undefined;
  const waiting = !!mine?.pairingExpiresAt;
  useEffect(()=>{
    if (busy) return;
    const refresh=()=>{if (!document.hidden) void load();};
    const start = !mode ? setTimeout(refresh,0) : undefined;
    const timer = mode==="pending" || mode==="linked" ? setInterval(refresh,waiting?5000:30000) : undefined;
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[busy,mode,waiting,load]);

  const connect = mode==="off";
  return <section className="dh-service dh-tg" aria-label="Telegram руководителя">
    <Send/>
    <div>
      <b>Telegram руководителя</b>
      {!status && !error && <p role="status">Проверяю подключение…</p>}
      {mode==="other" && <p>Подключением управляет другой руководитель.</p>}
      {connect && <p>Обсуждайте проекты и проверяйте поручения в личном чате с ботом.</p>}
      {connect && !editing && <button onClick={()=>setEditing(true)}>Подключить Telegram</button>}
      {connect && editing && <form autoComplete="off" onSubmit={e=>{
        e.preventDefault();
        const token=String(new FormData(e.currentTarget).get("botToken") ?? "").trim();
        e.currentTarget.reset();
        void load("connect", {token});
      }}>
        <p>Создайте отдельного бота командой /newbot у <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather<ArrowUpRight/></a>. Не используйте бота сотрудников или клиентов.</p>
        <label>Токен бота из @BotFather
          <input type="password" name="botToken" placeholder="Вставьте токен" required maxLength={120}
            autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={!!busy}/>
        </label>
        <small>Токен хранится в зашифрованном виде. Сообщения и файлы, отправленные боту, проходят через Telegram.</small>
        <div className="dh-tg-actions">
          <button type="submit" className="dh-primary" disabled={!!busy}>{busy?"Проверяю…":"Проверить и подключить"}</button>
          <button type="button" disabled={!!busy} onClick={()=>{setEditing(false);setError("");}}>Отмена</button>
        </div>
      </form>}
      {mine && <>
        <p><strong>@{mine.botUsername}</strong> · {mine.state==="linked"?"Подключено аккаунтов: "+mine.accounts.length:
          mine.state==="pending"?"Ожидает привязки":"Нет подключённых аккаунтов"}</p>
        {mine.accounts.length>0 && <ul className="dh-tg-accounts" aria-label="Подключённые аккаунты Telegram">
          {mine.accounts.map(a=>{
            const title=(a.name?a.name+" · ":"")+"ID ••••"+a.suffix;
            return <li key={a.key}>
              <span>{title}</span>
              {leaving===a.key ? <>
                <p>Отключить этот аккаунт? Он потеряет доступ к кабинету через Telegram.</p>
                <div className="dh-tg-actions">
                  <button disabled={!!busy} className="dh-tg-remove" onClick={()=>void load("unlink",{account:a.key})}>Да, отключить аккаунт</button>
                  <button disabled={!!busy} onClick={()=>setLeaving(undefined)}>Оставить</button>
                </div>
              </> : <button disabled={!!busy} className="dh-tg-remove" aria-label={"Отключить аккаунт "+title} onClick={()=>setLeaving(a.key)}>Отключить</button>}
            </li>;
          })}
        </ul>}
        {mine.groups.length>0 && <>
          <b>Группы</b>
          <ul className="dh-tg-accounts" aria-label="Группы Telegram">
            {mine.groups.map(g=><li key={g.key}>
              <span>{g.title}</span>
              <button disabled={!!busy} className={g.state==="on"?"dh-tg-remove":undefined}
                aria-label={(g.state==="on"?"Не читать группу ":"Читать группу ")+g.title}
                onClick={()=>void load("group",{group:g.key,read:g.state!=="on"})}>{g.state==="on"?"Не читать":"Читать группу"}</button>
              {g.people.length>0 && <details>
                <summary>{"Участники: "+g.people.filter(p=>p.role!=="left").length+(g.size?" из "+g.size:"")}</summary>
                <ul className="dh-tg-people">{g.people.map(p=><li key={p.id}>
                  <span>{p.name}{p.username?" · @"+p.username:""}{p.bot?" · бот":""}{{owner:" · владелец",admin:" · администратор",left:" · вышел"}[p.role]??""}</span>
                  <code>{p.id}</code>
                </li>)}</ul>
                <button type="button" onClick={()=>void navigator.clipboard.writeText(g.people.map(p=>[p.id,p.name,p.username?"@"+p.username:""].join("\t")).join("\n")).then(()=>setNotice("Список скопирован."),()=>setError("Не удалось скопировать список."))}>Скопировать список</button>
                <p>Telegram сообщает боту только администраторов. Остальные появятся здесь, когда напишут в группу, войдут или выйдут.</p>
              </details>}
              <p>{g.left ? "Бота удалили из этой группы." : g.state!=="on" ? "Сообщения не сохраняются." :
                "Новые сообщения сохраняются и раскладываются по проектам. Задачи создаются без подтверждения."}
                {!g.left && !g.admin && " Чтобы бот видел все сообщения, назначьте его администратором группы."}</p>
            </li>)}
          </ul>
          <small>Предупредите участников: переписка сохраняется в кабинете, а её текст обрабатывает Codex (OpenAI). Участники группы не получают доступ к кабинету.</small>
        </>}
        {invite && <>
          <p>Откройте ссылку в нужном аккаунте Telegram и нажмите «Запустить». Она сработает один раз. Тот, кто её откроет, увидит ваши проекты и задачи.</p>
          <a className="dh-primary" target="_blank" rel="noreferrer" href={invite.url}>Открыть в Telegram<ArrowUpRight/></a>
          <button type="button" onClick={()=>void navigator.clipboard.writeText(invite.url).then(()=>setNotice("Ссылка скопирована."),()=>setError("Не удалось скопировать ссылку."))}>Скопировать ссылку</button>
          <small>До {new Date(invite.expires).toLocaleTimeString("ru-RU",{timeZone:"Europe/Moscow",hour:"2-digit",minute:"2-digit"})} по Москве</small>
        </>}
        {!invite && !mine.full &&
          <button disabled={!!busy} onClick={()=>void load("renew")}>{mine.state==="linked"?"Добавить аккаунт":"Новая ссылка на 10 минут"}</button>}
        {mine.state==="linked" &&
          <a target="_blank" rel="noreferrer" href={"https://t.me/"+mine.botUsername}>Открыть чат<ArrowUpRight/></a>}
        <small role="status">{mine.error || (mine.online ? "Бот получает обновления." : "Жду подтверждения запуска бота.")}</small>
        {confirm ? <>
          <p>Удалить токен и привязки всех аккаунтов? Доступ к кабинету через Telegram прекратится. Проекты и задачи останутся.</p>
          <div className="dh-tg-actions">
            <button disabled={!!busy} className="dh-tg-remove" onClick={()=>void load("disconnect")}>Да, отключить</button>
            <button disabled={!!busy} onClick={()=>setConfirm(false)}>Отмена</button>
          </div>
        </> : <div className="dh-tg-actions">
          <button disabled={!!busy} onClick={()=>void load("test")}>{busy?"Проверяю…":"Проверить токен"}</button>
          <button disabled={!!busy} className="dh-tg-remove" onClick={()=>setConfirm(true)}>Отключить бота</button>
        </div>}
      </>}
      {notice && <p role="status" className="dh-tg-success"><Check/>{notice}</p>}
      {error && <><p className="dh-warn" role="alert">{error}</p><button disabled={!!busy} onClick={()=>void load()}>Обновить состояние</button></>}
      {status && mode!=="other" && <details>
        <summary>Команды в Telegram</summary>
        <p>Откройте /menu или напишите задачу своими словами. Проверьте разбор через /draft. Для подтверждения и отмены используйте кнопки под черновиком.</p>
        <dl>
          <dt>План и поручения</dt>
          <dd>/today · /tasks · /late · /delegated · /review</dd>
          <dt>Проекты и беседы</dt>
          <dd>/projects · /create Название · /general · /chats · /new</dd>
          <dt>Материалы и память</dt>
          <dd>/memory · /materials · /save · /history</dd>
          <dt>Озвучить последний ответ</dt>
          <dd>/listen при доступной озвучке на сервере</dd>
        </dl>
      </details>}
    </div>
  </section>;
}
