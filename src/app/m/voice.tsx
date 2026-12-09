"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";

type State = "idle" | "rec" | "busy";

/**
 * «Надиктовать»: speech → text on our own server (local whisper), then into the field.
 * The browser lets a page use the microphone only over HTTPS (or on localhost). Over plain http — how Рюрик is
 * reached now — the phone's own recorder opens instead: record, tap «Готово», and the file comes back here.
 */
export function VoiceButton({ onText, label = "Надиктовать" }: { onText: (text: string) => void; label?: string }) {
  const [state, setState] = useState<State>("idle");
  const [live] = useState(() => typeof window !== "undefined" && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined");
  const rec = useRef<MediaRecorder | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      const r = rec.current;
      if (r && r.state === "recording") { r.onstop = () => r.stream.getTracks().forEach((t) => t.stop()); r.stop(); }
    };
  }, []);

  const send = async (blob: Blob) => {
    setState("busy");
    try {
      const res = await fetch("/api/m/voice", { method: "POST", body: blob, headers: { "content-type": blob.type || "application/octet-stream" } });
      const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Не удалось распознать запись");
      if (!alive.current) return;
      if (j.text) onText(j.text);
      else toast.info("Не расслышал — скажите ещё раз, ближе к телефону");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      if (alive.current) setState("idle");
    }
  };

  const start = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        void send(new Blob(chunks, { type: r.mimeType || "audio/webm" }));
      };
      r.start();
      rec.current = r;
      setState("rec");
    } catch {
      toast.error("Нет доступа к микрофону — разрешите его в настройках браузера");
    }
  };

  const click = () => {
    if (state === "busy") return;
    if (state === "rec") return void rec.current?.stop();
    if (live) void start();
    else file.current?.click();
  };

  return (
    <>
      <button type="button" className="dm-voice" data-state={state} onClick={click} disabled={state === "busy"}
        aria-label={state === "rec" ? "Закончить запись" : state === "busy" ? "Распознаю речь" : label}>
        {state === "busy" ? <Loader2 className="size-4 animate-spin" /> : state === "rec" ? <Square className="size-3.5" /> : <Mic className="size-4" />}
        <span aria-hidden>{state === "busy" ? "Распознаю…" : state === "rec" ? "Готово" : label}</span>
      </button>
      <input ref={file} type="file" accept="audio/*" capture hidden data-testid="m-voice-file" tabIndex={-1}
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void send(f); }} />
    </>
  );
}

/** Adds dictated text to a field: after what is there, first letter capital. */
export function appendTo(el: HTMLTextAreaElement | HTMLInputElement | null, text: string) {
  if (!el) return;
  const joined = `${el.value.trim()} ${text}`.trim();
  el.value = joined.charAt(0).toUpperCase() + joined.slice(1);
  el.focus();
}
