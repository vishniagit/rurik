"use client";

import { useEffect, useRef, useState } from "react";
import { AudioLines, Check, FileAudio, Mic, Square, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_MEETING_BYTES, MAX_MEETING_SECONDS, MAX_MEETING_TEXT } from "@/lib/director/transcript";
import { writable } from "@/lib/director/types";
import { validTag } from "@/lib/director/topics";
import { Modal, projectName, type Ready } from "./panels";
import "./transcript.css";

const folder = "Расшифровки";
const types: Record<string, string> = {
  mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "audio/mp4", wav: "audio/wav",
  webm: "audio/webm", ogg: "audio/ogg", oga: "audio/ogg", flac: "audio/flac",
};
const accept = Object.keys(types).map(ext => "." + ext).join(",");
const formats = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
const pad = (n: number) => String(n).padStart(2, "0");
const time = (n: number) => pad(Math.floor(n / 60)) + ":" + pad(n % 60);
const limit = Math.floor(MAX_MEETING_SECONDS / 60) + " мин · до " + MAX_MEETING_BYTES / 1048576 + " МиБ";
const long = "Запись слишком большая. Выберите более короткий фрагмент.";
type Clip = { audio: Blob; name: string };
type Phase = "ready" | "permission" | "recording" | "stopping" | "recognizing" | "saving";

function Player({ clip }: { clip: Clip }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current!;
    const url = URL.createObjectURL(clip.audio);
    el.src = url;
    return () => {
      el.pause();
      el.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [clip]);
  return <audio aria-label="Прослушать запись" controls preload="metadata" ref={ref} />;
}

export function Transcript({ h, close }: { h: Ready; close: () => void }) {
  const { view, stop: stopChat } = h;
  const [origin] = useState(() => ({
    project: view.projectId, chat: view.chatId, name: projectName(view, view.projectId),
  }));
  const [initialTitle] = useState(() => "Встреча · " + new Date().toLocaleString("ru-RU", {
    timeZone: "Europe/Moscow", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit",
  }));
  const [title, setTitle] = useState(initialTitle);
  const [topics, setTopics] = useState("");
  const [text, setText] = useState("");
  const [clip, setClip] = useState<Clip>();
  const [phase, setPhase] = useState<Phase>("ready");
  const [elapsed, setElapsed] = useState(0);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const operation = useRef<AbortController | null>(null);
  const finish = useRef<(() => void) | null>(null);
  const saving = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const mimeType = h.secure && typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
    ? formats.find(type => MediaRecorder.isTypeSupported(type)) : undefined;
  const project = view.projects.find(p => p.id === origin.project);
  const locationChanged = view.projectId !== origin.project || view.chatId !== origin.chat;
  const editable = !locationChanged && (!origin.project || (project && writable(project, view.me)));
  const locked = phase !== "ready";
  const dirty = !!(text.trim() || topics.trim() || title !== initialTitle || clip || locked);
  const tags = [...new Set(topics.split(/[\s,#]+/).filter(Boolean).map(tag => "#" + tag.toLowerCase()))];
  const validTopics = tags.every(validTag);
  const body = (tags.length ? tags.join(" ") + "\n\n" : "") + text.trim();
  const tooLong = body.length > MAX_MEETING_TEXT;
  const ready = !!(editable && title.trim() && text.trim() && validTopics && !tooLong && !clip && !locked && !h.busy && h.online);

  useEffect(() => {
    stopChat();
    const hidden = () => {
      if (document.hidden) finish.current?.();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      operation.current?.abort();
    };
  }, [stopChat]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  function dismiss(event?: { preventDefault(): void }) {
    event?.preventDefault();
    if (saving.current || (dirty && !confirm("Закрыть без сохранения? Запись и черновик будут удалены из окна."))) return;
    operation.current?.abort();
    close();
  }
  function cancel() {
    operation.current?.abort();
    operation.current = null;
    setPhase("ready");
    setNote(clip ? "Распознавание отменено. Запись можно отправить повторно." : "Запись отменена.");
  }
  function choose(file?: File) {
    if (!file || locked) return;
    setError("");
    setNote("");
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!Object.hasOwn(types, ext)) return setError("Выберите MP3, M4A, MP4, WAV, OGG, WebM или FLAC.");
    if (!file.size || file.size > MAX_MEETING_BYTES) return setError(file.size ? long : "Файл пуст.");
    setClip({ audio: file.slice(0, file.size, types[ext]), name: file.name });
    if (!title.trim() || title === initialTitle) setTitle(file.name.replace(/\.[^.]+$/, "").slice(0, 240) || initialTitle);
  }
  async function record() {
    if (!mimeType || operation.current || locked) return;
    const task = operation.current = new AbortController();
    setNote("");
    setError("");
    setElapsed(0);
    setPhase("permission");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const release = () => stream.getTracks().forEach(track => track.stop());
      if (task.signal.aborted) return release();
      task.signal.addEventListener("abort", release, {once: true});
      if (document.hidden) return cancel();
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 96000 });
      const chunks: Blob[] = [];
      let size = 0;
      const start = Date.now();
      const stop = () => {
        if (recorder.state === "inactive") return;
        setPhase("stopping");
        recorder.stop();
        release();
      };
      finish.current = stop;
      const tick = window.setInterval(() => setElapsed(Math.floor((Date.now() - start) / 1000)), 500);
      const end = window.setTimeout(stop, MAX_MEETING_SECONDS * 1000 - 750);
      task.signal.addEventListener("abort", () => {
        clearInterval(tick);
        clearTimeout(end);
        finish.current = null;
        if (recorder.state !== "inactive") recorder.stop();
      }, {once: true});
      const fail = (message: string) => {
        if (task.signal.aborted) return;
        cancel();
        setNote("");
        setError(message);
      };
      recorder.onerror = () => fail("Запись прервалась. Проверьте микрофон.");
      recorder.ondataavailable = ({data}) => {
        if (task.signal.aborted || !data.size) return;
        size += data.size;
        if (size > MAX_MEETING_BYTES) return fail(long);
        chunks.push(data);
      };
      recorder.onstop = () => {
        if (task.signal.aborted) return;
        if (!size) return fail("Запись пуста. Попробуйте ещё раз.");
        const audio = new Blob(chunks, { type: (recorder.mimeType || mimeType).split(";")[0] });
        task.abort();
        operation.current = null;
        setClip({ audio, name: "Запись с микрофона" });
        setPhase("ready");
      };
      recorder.start(1000);
      setPhase("recording");
    } catch {
      if (task.signal.aborted) return;
      cancel();
      setNote("");
      setError("Не удалось начать запись. Проверьте доступ к микрофону или выберите аудиофайл.");
    }
  }
  async function recognize() {
    if (!clip || operation.current || locked) return;
    const task = operation.current = new AbortController();
    setPhase("recognizing");
    setError("");
    setNote("");
    try {
      const res = await fetch("/api/director/transcript", {
        method:"POST", headers:{"Content-Type":clip.audio.type}, body:clip.audio,
        signal:task.signal, cache:"no-store", redirect:"error",
      });
      const result = await res.json().catch(() => null);
      if (task.signal.aborted) return;
      const value = typeof result?.text === "string" && result.text.trim();
      if (!res.ok || !value) {
        setError(typeof result?.error === "string" ? result.error :
          res.status === 413 ? long : "Не удалось получить текст. Проверьте запись и повторите.");
        return;
      }
      setText(current => current.trim() ? current.trimEnd() + "\n\n" + value : value);
      setClip(undefined);
      setNote("Текст готов. Проверьте имена, даты и суммы перед сохранением.");
    } catch {
      if (!task.signal.aborted) setError("Связь с сервером прервалась. Запись осталась в этом окне.");
    } finally {
      if (!task.signal.aborted) {
        operation.current = null;
        setPhase("ready");
      }
    }
  }
  async function save() {
    if (!ready || saving.current) return;
    saving.current = true;
    setPhase("saving");
    setError("");
    setNote("");
    try {
      const result = await h.change({ op:"material", title:title.trim(), folder, body });
      if (!result || result.chatId !== origin.chat || result.projectId !== origin.project) {
        setError("Сохранение не подтверждено. Черновик остался в окне. Проверьте подключение и доступ к проекту.");
        return;
      }
      toast.success("Текст добавлен в «" + origin.name + "» · " + folder);
      close();
    } catch {
      setError("Не удалось сохранить текст. Проверьте соединение и повторите.");
    } finally {
      saving.current = false;
      setPhase("ready");
    }
  }

  return <Modal title="Расшифровка" close={dismiss}>
    <div className="dh-transcript">
      <p className="dh-tr-destination">{origin.name} · Материалы · {folder}</p>
      {editable && <section aria-label="Запись встречи" className="dh-tr-source">
        {phase === "permission" || phase === "recording" || phase === "stopping" ? <>
          <div className="dh-tr-row">
            <b><Mic aria-hidden="true"/>{phase === "permission" ? "Разрешите доступ к микрофону" :
              phase === "stopping" ? "Завершаю запись…" : <>Идёт запись <time>{time(elapsed)}</time></>}</b>
          </div>
          <div className="dh-tr-row">
            {phase === "recording" && <button className="dh-primary" onClick={()=>finish.current?.()}><Square/>Остановить</button>}
            <button onClick={cancel}>Отменить запись</button>
          </div>
        </> : clip ? <>
          <b><FileAudio/>{clip.name}</b>
          {phase === "recognizing" ? <div className="dh-tr-row">
            <span role="status">Распознаю речь…</span>
            <button onClick={cancel}>Отменить</button>
          </div> : <>
            <Player clip={clip}/>
            <div className="dh-tr-row">
              <button className="dh-primary" onClick={()=>void recognize()} disabled={!h.online || !h.serverSpeech}>
                <AudioLines/>{text.trim() ? "Распознать и добавить" : "Распознать"}
              </button>
              <button onClick={()=>{
                if (!confirm("Убрать запись из окна?")) return;
                setClip(undefined);setError("");setNote("");
              }}><X/>Убрать запись</button>
            </div>
          </>}
        </> : h.serverSpeech ? <>
          <div className="dh-tr-row">
            <button onClick={()=>picker.current?.click()} disabled={locked}><FileAudio/>Выбрать файл</button>
            {mimeType && <button onClick={()=>void record()} disabled={locked}><Mic/>Записать</button>}
            <input ref={picker} hidden type="file" accept={accept} aria-label="Аудиофайл встречи"
              onChange={e=>{ choose(e.currentTarget.files?.[0]);e.currentTarget.value=""; }}/>
          </div>
          <small>MP3, M4A, MP4, WAV, OGG, WebM, FLAC · до {limit}</small>
          {!mimeType && <small>Для записи нужен браузер с микрофоном и защищённое подключение.</small>}
        </> : null}
        {!h.serverSpeech && <div className="dh-tr-row">
          <span>{h.checking ? "Проверяю распознавание…" : "Распознавание недоступно. Вставьте готовый текст."}</span>
          <button onClick={()=>void h.checkServices()} disabled={locked || h.checking}>Проверить ещё раз</button>
        </div>}
        {h.serverSpeech && <small>{phase === "recording" ? "Оставьте вкладку открытой. При сворачивании запись остановится." :
          "Аудио передаётся на сервер Рюрика только для распознавания. В материалах останется текст."}</small>}
      </section>}
      {error && <p role="alert">{error}</p>}
      {note && <p role="status">{note}</p>}
      <label>Название
        <input value={title} onChange={e=>setTitle(e.target.value)} maxLength={240} disabled={locked} required/>
      </label>
      <label>Темы
        <input value={topics} onChange={e=>setTopics(e.target.value)} maxLength={180} placeholder="Например, #договор #склад"
          disabled={locked} aria-invalid={!validTopics}/>
      </label>
      {!validTopics && <p role="alert">Метка до 50 знаков. Начните с буквы или цифры. Допустимы дефис и подчёркивание.</p>}
      <label>Текст встречи
        <textarea value={text} onChange={e=>setText(e.target.value)} readOnly={locked} aria-invalid={tooLong}
          placeholder="Здесь появится расшифровка. Можно вставить свой текст." rows={6}/>
      </label>
      {tooLong && <p role="alert">Сократите текст или темы на {body.length-MAX_MEETING_TEXT} симв. Лимит — {MAX_MEETING_TEXT}.</p>}
      {!editable && <p role="alert">{locationChanged ? "Беседа изменилась. Скопируйте текст перед закрытием." :
        "У вас нет права добавлять материалы в этот проект."}</p>}
      {!h.online && <p role="status">Для распознавания и сохранения нужно подключение к сети.</p>}
      <div className="dh-tr-row dh-tr-submit">
        <small>{body.length.toLocaleString("ru-RU")} / {MAX_MEETING_TEXT.toLocaleString("ru-RU")}</small>
        <button className="dh-primary" onClick={()=>void save()} disabled={!ready}>
          <Check/>{phase === "saving" ? "Сохраняю…" : "Сохранить в материалы"}
        </button>
      </div>
    </div>
  </Modal>;
}
