"use client";

import { useEffect, useState } from "react";
import { Eye } from "lucide-react";
import type { ReviewSettings } from "@/lib/director/review";
import type { View } from "@/lib/director/types";

const endpoint = "/api/director";
async function current(signal?: AbortSignal): Promise<ReviewSettings> {
  const res = await fetch(endpoint + "?review=settings", { cache: "no-store", redirect: "error", signal });
  if (!res.ok) throw new Error();
  return res.json();
}

export function ReviewAccess({ view, preview }: { view: View; preview: () => void }) {
  const [settings, setSettings] = useState<ReviewSettings>();
  const [selected, select] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const mine = view.people.find(p => p.id === view.me);
  const candidates = view.people.filter(p => p.id !== view.me && p.leader);
  const chosen = candidates.find(p => p.id === selected);
  const active = settings?.role === "owner";

  useEffect(() => {
    const request = new AbortController();
    current(request.signal).then(setSettings).catch(() => {
      if (!request.signal.aborted) setError("Не удалось проверить доступ. Откройте настройки ещё раз.");
    });
    return () => request.abort();
  }, []);

  async function change() {
    if (busy || !settings || (!active && !chosen)) return;
    setBusy(true);
    setError("");
    setSaved("");
    try {
      const res = await fetch(endpoint, {
        method: "POST", cache: "no-store", redirect: "error", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ op: "configure-review", viewerId: active ? null : chosen?.id }),
      });
      if (!res.ok) throw new Error();
      const next = await current();
      setSettings(next);
      select("");
      if (active ? next.role !== "none" : next.viewerId !== selected) throw new Error();
      setSaved(active ? "Просмотр отключён." : "Доступ включён. Проекты открываются только для чтения.");
    } catch {
      setError("Не удалось подтвердить изменение доступа. Заново откройте настройки и проверьте состояние.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="dh-review-access">
    <strong>Кабинет · {mine?.name || "Руководитель"}</strong>
    {!settings && !error && <p role="status">Проверяю доступ…</p>}
    {(active || (settings?.role === "none" && candidates.length > 0)) && (
      <details>
        <summary><Eye aria-hidden />{active ? "Только чтение · " + (settings.viewerName || "Доступ включён") : "Доступ для проверки"}</summary>
        <p>Проверяющий видит ваши текущие и будущие проекты, подтверждённые записи, материалы и общие задачи. Личные беседы, черновики и личные задачи закрыты.</p>
        {active ? <>
          <button type="button" className="dh-primary" disabled={busy} onClick={preview}>Что видит проверяющий</button>
          <p>После отключения у проверяющего снова откроется его собственный кабинет.</p>
        </> :
          <label>Кто сможет просматривать проекты
            <select value={selected} disabled={busy} onChange={e => {select(e.target.value); setSaved("");}}>
              <option value="">Выберите пользователя</option>
              {candidates.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>}
        {!active && chosen && <p>У пользователя «{chosen.name}» вместо своего кабинета откроется просмотр ваших проектов без редактирования. Его прежние данные сохранятся.</p>}
        <button className={active ? "" : "dh-primary"} type="button" disabled={busy || (!active && !chosen)} onClick={change}>
          {busy ? "Сохраняю…" : active ? "Отключить просмотр" : "Разрешить только чтение"}
        </button>
      </details>
    )}
    {saved && <p role="status">{saved}</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
