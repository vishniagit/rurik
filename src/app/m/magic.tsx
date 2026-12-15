"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, X, ChevronLeft, ArrowUpRight } from "lucide-react";
import { toast } from "sonner";
import { VoiceButton } from "@/components/voice-input";
import type { Draft, Option } from "@/lib/magic";
import { confirmMagic, planMagic } from "@/server/magic";
import { tgHaptic } from "@/lib/telegram/webapp";

type Props = { initialText?: string; meId: string; users: Option[]; clients: Option[]; context: string; onDone: () => void };
export function Magic({ initialText = "", meId, users, clients, context, onDone }: Props) {
  const router = useRouter();
  const [text, setText] = useState(initialText);
  const [voice, setVoice] = useState(false);
  const [busy, start] = useTransition();
  const [ai, setAI] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [plan, setPlan] = useState<{ items: Draft[]; id: string; engine: string } | null>(null);
  const analyze = () =>
    start(async () => {
      setError("");
      setConflict(false);
      try {
        const result = await planMagic({ text, context, useAI: ai });
        if ("error" in result) setError(result.error);
        else setPlan(result);
      } catch {
        setError("Разбор недоступен. Повторите попытку.");
      }
    });
  const save = () =>
    start(async () => {
      if (!plan) return;
      try {
        const r = await confirmMagic({ id: plan.id, items: plan.items, allowConflict: conflict });
        if (!r.ok) {
          setConflict(!!r.conflict);
          setError(r.error ?? "Проверьте карточки");
          return;
        }
        tgHaptic("success");
        toast.success(r.repeat ? "Уже сохранено" : `Сохранено действий: ${plan.items.length}`);
        onDone();
        router.refresh();
      } catch {
        setError("Не удалось получить подтверждение. Повторите сохранение этих карточек.");
      }
    });
  const change = (i: number, patch?: Partial<Draft>) => {
    if (!plan) return;
    const items = patch ? plan.items.map((a, j) => (j === i ? { ...a, ...patch } : a)) : plan.items.filter((_, j) => i !== j);
    setPlan(items.length ? { ...plan, items } : null);
    setError("");
    setConflict(false);
  };
  return (
    <div className="dm-magic">
      {!plan ? (
        <>
          <div className="dm-compose">
            <label htmlFor="magic-input">
              <Sparkles size={17} /> Magic Plus
            </label>
            <textarea
              id="magic-input"
              rows={4}
              maxLength={5000}
              disabled={busy}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Андрею до пятницы проверить договор, а мне завтра в 11:00 позвонить клиенту"
            />
            <div className="dm-inlinebar">
              <VoiceButton
                endpoint="/api/m/voice"
                className="dm-voice"
                label="Голосом"
                disabled={busy}
                fileTestId="magic-audio"
                onBusyChange={setVoice}
                onText={(s) => setText((prev) => [prev, s].filter(Boolean).join(" "))}
              />
              <span>{text.length} / 5000</span>
            </div>
          </div>
          <label className="dm-switch">
            <input type="checkbox" checked={ai} disabled={busy} onChange={(e) => setAI(e.target.checked)} />
            <span>
              <b>Разобрать с Claude</b>
              <small>{ai ? "Текст будет передан настроенной модели." : "Сейчас текст разбирается локально."}</small>
            </span>
          </label>
          <button
            className="dm-button"
            data-primary
            type="button"
            disabled={busy || voice || text.trim().length < 2}
            onClick={analyze}
          >
            {busy ? "Разбираю…" : "Разобрать"}
            <ArrowUpRight size={17} />
          </button>
          <p className="dm-note dm-instruction">
            Можно надиктовать несколько поручений. Перед сохранением проверьте исполнителей и сроки.
          </p>
        </>
      ) : (
        <>
          <div className="dm-inlinebar">
            <button
              className="dm-voice"
              disabled={busy}
              onClick={() => {
                setPlan(null);
                setError("");
                setConflict(false);
              }}
            >
              <ChevronLeft size={16} />К тексту
            </button>
            <span>{plan.engine}</span>
          </div>
          {plan.items.map((a, i) => (
            <fieldset key={i} className="dm-draft" disabled={busy}>
              <div className="dm-inlinebar">
                <b>№ {i + 1}</b>
                <select
                  aria-label="Тип действия"
                  value={a.kind}
                  onChange={(e) => change(i, { kind: e.target.value as Draft["kind"] })}
                >
                  <option value="task">Задача</option>
                  <option value="event">Встреча</option>
                  <option value="note">Заметка</option>
                </select>
                <button
                  type="button"
                  className="dm-sheet-close"
                  aria-label={`Убрать действие ${i + 1}`}
                  onClick={() => change(i)}
                >
                  <X size={18} />
                </button>
              </div>
              <textarea
                rows={2}
                className="dm-input"
                aria-label="Название действия"
                value={a.title}
                onChange={(e) => change(i, { title: e.target.value })}
              />
              {a.kind === "task" ? (
                <div className="dm-pair">
                  <label className="dm-field">
                    Кому
                    <select className="dm-input" value={a.assignee} onChange={(e) => change(i, { assignee: e.target.value })}>
                      <option value="">Уточните имя</option>
                      {users.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.id === meId ? "Мне" : u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="dm-field">
                    Важность
                    <select
                      className="dm-input"
                      value={a.priority}
                      onChange={(e) => change(i, { priority: e.target.value as Draft["priority"] })}
                    >
                      <option value="high">Важно</option>
                      <option value="normal">Обычно</option>
                      <option value="low">Потом</option>
                    </select>
                  </label>
                </div>
              ) : null}
              {a.kind !== "note" ? (
                <div className="dm-pair">
                  <label className="dm-field">
                    Дата
                    <input
                      className="dm-input"
                      type="date"
                      value={a.date}
                      onChange={(e) => change(i, { date: e.target.value })}
                    />
                  </label>
                  <label className="dm-field">
                    Время, МСК
                    <input
                      className="dm-input"
                      type="time"
                      value={a.time}
                      onChange={(e) => change(i, { time: e.target.value })}
                    />
                  </label>
                </div>
              ) : null}
              <select
                className="dm-input"
                aria-label="Клиент"
                value={a.clientId}
                onChange={(e) => change(i, { clientId: e.target.value })}
              >
                <option value="">{a.kind === "note" ? "Выберите клиента" : "Без клиента"}</option>
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </fieldset>
          ))}
          <div className="dm-confirm">
            {error ? (
              <p role="alert" className="dm-error">
                {error}
              </p>
            ) : null}
            <button type="button" className="dm-button" data-primary disabled={busy} onClick={save}>
              {busy ? "Сохраняю…" : conflict ? "Всё равно сохранить" : `Подтвердить · ${plan.items.length}`}
            </button>
          </div>
        </>
      )}
      {error && !plan ? (
        <p role="alert" className="dm-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
