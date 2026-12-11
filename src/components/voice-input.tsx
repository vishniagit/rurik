"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { buttonVariants } from "@/components/ui/button";
import { MAX_VOICE_BYTES, MAX_VOICE_SECONDS } from "@/lib/voice/limits";

type State = "idle" | "starting" | "rec" | "busy";

export function VoiceButton({ onText, onBusyChange, label = "Надиктовать", endpoint, className, fileTestId, disabled }: {
  onText: (text: string) => void;
  onBusyChange?: (busy: boolean) => void;
  label?: string;
  endpoint: string;
  className?: string;
  fileTestId?: string;
  disabled?: boolean;
}) {
  const [state, setState] = useState<State>("idle");
  const [fileOnly, setFileOnly] = useState(false);
  const rec = useRef<MediaRecorder | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const alive = useRef(true);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const upload = useRef<AbortController | null>(null);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      clearTimeout(timer.current);
      upload.current?.abort();
      const r = rec.current;
      if (r) {
        r.onstop = null;
        r.onerror = null;
        if (r.state !== "inactive") r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const changeState = (next: State) => {
    setState(next);
    onBusyChange?.(next !== "idle");
  };

  const send = async (blob: Blob) => {
    if (!blob.size || blob.size > MAX_VOICE_BYTES) {
      toast.error(blob.size ? "Аудиофайл больше 9 МБ" : "Пустая запись");
      changeState("idle");
      return;
    }
    changeState("busy");
    const controller = new AbortController();
    upload.current = controller;
    try {
      const res = await fetch(endpoint, { method: "POST", body: blob, signal: controller.signal, headers: { "content-type": blob.type || "application/octet-stream" } });
      const j = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Не удалось распознать запись");
      if (!alive.current) return;
      if (j.text) onText(j.text);
      else toast.info("Речь не распознана. Попробуйте записать ещё раз.");
    } catch (e) {
      if (alive.current) toast.error((e as Error).message);
    } finally {
      upload.current = null;
      if (alive.current) changeState("idle");
    }
  };

  const start = async () => {
    let stream: MediaStream | undefined;
    changeState("starting");
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onerror = () => {
        clearTimeout(timer.current);
        r.onstop = null;
        r.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
        changeState("idle");
        toast.error("Запись прервалась. Попробуйте ещё раз.");
      };
      r.onstop = () => {
        clearTimeout(timer.current);
        r.stream.getTracks().forEach((t) => t.stop());
        rec.current = null;
        if (alive.current) void send(new Blob(chunks, { type: r.mimeType || chunks[0]?.type || "audio/webm" }));
      };
      r.start();
      rec.current = r;
      timer.current = setTimeout(() => { if (r.state === "recording") r.stop(); }, (MAX_VOICE_SECONDS - 1) * 1000);
      changeState("rec");
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      if (!alive.current) return;
      setFileOnly(true);
      changeState("idle");
      toast.info("Микрофон недоступен. Нажмите ещё раз, чтобы выбрать аудиозапись.");
    }
  };

  const click = () => {
    if (state === "rec" && rec.current?.state === "recording") {
      rec.current.stop();
      return;
    }
    if (state !== "idle") return;
    if (!fileOnly && window.isSecureContext && typeof navigator.mediaDevices?.getUserMedia === "function" && typeof MediaRecorder !== "undefined") void start();
    else file.current?.click();
  };

  const caption = state === "starting" ? "Микрофон…" : state === "busy" ? "Распознаю…" : state === "rec" ? "Готово" : label;
  const waiting = state === "starting" || state === "busy";
  return (
    <>
      <button type="button" className={className ?? buttonVariants({ variant: "ghost", size: "lg" })} data-state={state}
        onClick={click} disabled={disabled || waiting} aria-label={state === "rec" ? "Готово, закончить запись" : undefined}>
        {waiting ? <Loader2 className="size-4 animate-spin" /> : state === "rec" ? <Square className="size-3.5" /> : <Mic className="size-4" />}
        {caption}
      </button>
      <input ref={file} type="file" accept="audio/*" capture hidden data-testid={fileTestId} tabIndex={-1}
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
