"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, Send } from "lucide-react";
import type { botState } from "@/server/director-telegram/config";
import "./telegram-settings.css";

type Status = ReturnType<typeof botState>;
type Result = {bot?: Status; code?:string; verified?:boolean; error?:string};
type Action = "connect" | "renew" | "test" | "disconnect";

export function TelegramSettings() {
  const [status,setStatus] = useState<Status>();
  const [link,setLink] = useState<{revision:string; url:string}>();
  const [busy,setBusy] = useState<Action>();
  const [notice,setNotice] = useState("");
  const [error,setError] = useState("");
  const [editing,setEditing] = useState(false);
  const [confirm,setConfirm] = useState(false);
  const sequence = useRef(0);
  const revision = status?.revision ?? null;
  const load = useCallback(async (op?:Action, token?:string) => {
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
        body: op ? JSON.stringify({op,token,revision}) : undefined,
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
      if (bot.state==="pending" && bot.revision && bot.botUsername && result.code) {
        setLink({revision:bot.revision,url:"https://t.me/"+bot.botUsername+"?start="+result.code});
      } else if (bot.state!=="pending") setLink(undefined);
      if (op) {
        setEditing(false);
        setConfirm(false);
        if (op==="disconnect") setNotice("Бот отключён. Токен и привязка удалены из этой установки.");
      }
    } catch {
      if (sequence.current === request) setError("Нет ответа от кабинета. Проверьте соединение и обновите состояние.");
    } finally {
      if (op && sequence.current === request) setBusy(undefined);
    }
  },[revision]);

  const mode=status?.state;
  useEffect(()=>{
    if (busy) return;
    const refresh=()=>{if (!document.hidden) void load();};
    const start = !mode ? setTimeout(refresh,0) : undefined;
    const timer = mode==="pending" || mode==="linked" ? setInterval(refresh,mode==="pending"?5000:30000) : undefined;
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      clearTimeout(start);
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[busy,mode,load]);

  const connect = mode==="off";
  const mine = status && status.state!=="off" && status.state!=="other";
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
        void load("connect", token);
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
        <p><strong>@{status.botUsername}</strong> · {status.state==="linked"?"Привязан аккаунт ••••"+status.accountSuffix:
          status.state==="pending"?"Ожидает привязки":"Ссылка истекла"}</p>
        {status.state==="pending" && link?.revision===status.revision && link && <>
          <p>Откройте ссылку в своём аккаунте и нажмите «Запустить». Ссылка одноразовая, не пересылайте её.</p>
          <a className="dh-primary" target="_blank" rel="noreferrer" href={link.url}>Открыть в Telegram<ArrowUpRight/></a>
          <small>До {new Date(status.pairingExpiresAt!).toLocaleTimeString("ru-RU",{timeZone:"Europe/Moscow",hour:"2-digit",minute:"2-digit"})} по Москве</small>
        </>}
        {status.state!=="linked" && link?.revision!==status.revision &&
          <button disabled={!!busy} onClick={()=>void load("renew")}>Новая ссылка на 10 минут</button>}
        {status.state==="linked" &&
          <a target="_blank" rel="noreferrer" href={"https://t.me/"+status.botUsername}>Открыть чат<ArrowUpRight/></a>}
        <small role="status">{status.error || (status.online ? "Бот получает обновления." : "Жду подтверждения запуска бота.")}</small>
        {confirm ? <>
          <p>Удалить токен и привязку? Доступ к кабинету через Telegram прекратится. Проекты и задачи останутся.</p>
          <div className="dh-tg-actions">
            <button disabled={!!busy} className="dh-tg-remove" onClick={()=>void load("disconnect")}>Да, отключить</button>
            <button disabled={!!busy} onClick={()=>setConfirm(false)}>Отмена</button>
          </div>
        </> : <div className="dh-tg-actions">
          <button disabled={!!busy} onClick={()=>void load("test")}>{busy?"Проверяю…":"Проверить токен"}</button>
          <button disabled={!!busy} className="dh-tg-remove" onClick={()=>setConfirm(true)}>Отключить</button>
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
