"use client";
import { operationId } from "@/lib/director/id";
import { AGENTS, type AgentMode } from "@/lib/director/agents";
import { useCallback, useEffect, useRef, useState } from "react";
import { type Card, type Command, type View, type RequestData, voiceConfirm } from "@/lib/director/types";
import { taskLead, taskDictation, discussedTasks, confirmableSpeech } from "@/lib/director/voice-tasks";
import { Conversation, type VoicePhase } from "@/app/(app)/day/conversation";
import { selectedNumbers } from "@/lib/director/plan";
import { DeviceVoice, installSpeechPack, speechPack } from "./device-voice";
type Status = {model:string|null; enabled:boolean; speech:boolean; tts:boolean; standalone:boolean};
export const endpoint = "/api/director";
export { taskLead };
type DraftAck = Pick<View, "chatId" | "revision" | "input"> & { draft: true };
type SpeechRequest = { op: "voice"; chat: string; session: string; stop: boolean } | { op: "tts"; text: string };
type CancelRequest = { op: "cancel"; chatId: string; requestId: string; revision: number };
type CancelResult = { cancelled: true } | { cancelled: false; view: View };
type Flight = {
  cmd: Extract<Command, { op: "say" }>;
  controller: AbortController;
  sent?: RequestData;
  cancellation?: Promise<CancelResult | undefined>;
  skipped?: boolean;
};
async function request(data: RequestData | SpeechRequest | CancelRequest, signal?: AbortSignal) {
  const op = "cmd" in data ? data.cmd.op : data.op;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (op === "draft") headers["X-Rurik-Draft"] = "compact";
  const r = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(data),
    cache: "no-store",
    signal: signal ?? AbortSignal.timeout(op === "say" ? 120000 : op === "draft" ? 10000 : 25000),
  });
  if (r.redirected || r.status === 401 || r.status === 403)
    throw new Error("Проверьте доступ к кабинету. Возможно, нужно войти снова.");
  if (!r.ok) {
    const body = await r.json().catch(() => null);
    throw new Error(body?.error || "Сервер не подтвердил операцию. Обновите данные или повторите запрос.");
  }
  return r;
}
function failureMessage(e: unknown, op: Command["op"]) {
  if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError"))
    return op === "open" ? "Сервер долго не отвечает. Попробуйте открыть беседу ещё раз."
      : "Время ожидания истекло. Результат неизвестен. Обновите данные или повторите запрос.";
  if (e instanceof TypeError || e instanceof SyntaxError)
    return op === "draft" ? "Не удалось сохранить черновик. Текст остался в поле."
      : op === "open" ? "Не удалось загрузить беседу. Проверьте соединение."
      : "Связь прервалась. Сервер не подтвердил результат.";
  return e instanceof Error ? e.message : "Не удалось выполнить запрос.";
}
const labels: Record<VoicePhase, string> = {
  off: "",
  starting: "Включаю микрофон",
  listening: "Слушаю",
  talking: "Слышу вас",
  recognizing: "Распознаю",
  thinking: "Готовлю ответ",
  speaking: "Отвечаю",
};
export function joinSpeech(current: string, next: string) {
  const a = current.trimEnd(),
    b = next.trimStart();
  for (let n = Math.min(80, a.length, b.length); n >= 10; n--)
    if (a.slice(-n).toLowerCase() === b.slice(0, n).toLowerCase()) return a + b.slice(n);
  return a + (a ? " " : "") + b;
}
export function useChat(compact = false, initialSpeech=false) {
  const [agent, setAgent] = useState<AgentMode>("assistant");
  const activeAgent = useRef<AgentMode>("assistant");
  const selectAgent = useCallback((mode: AgentMode) => {
    activeAgent.current = mode;
    setAgent(mode);
  }, []);
  const [services,setServices]=useState<Status>();
  const [checking,setChecking]=useState(false);
  const [pack,setPack]=useState<Awaited<ReturnType<typeof speechPack>>>("unavailable");
  const [voiceOutput,setVoiceOutput]=useState(false);
  const [secure,setSecure]=useState(false);
  const [online,setOnline]=useState(true);
  const checks=useRef({id:0});
  const checkServices=useCallback(async()=>{
    const n=++checks.current.id;
    setChecking(true);
    setSecure(window.isSecureContext && !!navigator.mediaDevices?.getUserMedia);
    void speechPack().then(v=>{if(checks.current.id===n)setPack(v)});
    try{
      const r=await fetch(endpoint+"?status=1",{cache:"no-store",redirect:"error",signal:AbortSignal.timeout(6000)});
      if(!r.ok)throw Error();
      const info:Status=await r.json();
      if(checks.current.id===n)setServices(info);
    }catch{if(checks.current.id===n)setServices(undefined)}
    finally{if(checks.current.id===n)setChecking(false)}
  },[]);
  useEffect(()=>{
    const check=checks.current;
    const update=()=>setVoiceOutput(!!window.speechSynthesis?.getVoices().some(v=>v.localService && /^ru/i.test(v.lang)));
    const onlineChange=()=>{setOnline(navigator.onLine);if(navigator.onLine)void checkServices()};
    const start=setTimeout(()=>{update();setOnline(navigator.onLine);void checkServices()},0);
    window.addEventListener("online",onlineChange);
    window.addEventListener("offline",onlineChange);
    window.speechSynthesis?.addEventListener?.("voiceschanged",update);
    return ()=>{clearTimeout(start);check.id++;window.speechSynthesis?.removeEventListener?.("voiceschanged",update);window.removeEventListener("online",onlineChange);window.removeEventListener("offline",onlineChange)};
  },[checkServices]);
  const serverSpeech=services?.speech ?? initialSpeech;
  const canListen=secure && (serverSpeech || pack==="available");
  const canSpeak=voiceOutput||!!services?.tts;
  const [playing,setPlaying]=useState(false);
  const foreground = useRef(false);
  const flight = useRef<Flight | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [recover, setRecover] = useState("");
  const background = useRef<AbortController | null>(null);
  const [installing,setInstalling]=useState(false);
  const [view, setView] = useState<View>(),
    [text, setText] = useState(""),
    [error, setError] = useState(""),
    [pending, setPending] = useState<Command["op"]>(),
    [outgoing, setOutgoing] = useState<string>(),
    [freshTurn, setFreshTurn] = useState<string>(),
    [saved, setSaved] = useState<Command["op"]>(),
    [savingDraft, setSavingDraft] = useState(false),
    [canRetry, setCanRetry] = useState(false),
    [phase, setPhase] = useState<VoicePhase>("off"),
    [talk, setTalk] = useState(false),
    [spokenCards, setSpokenCards] = useState<Card[]>([]),
    [finishingDictation, setFinishingDictation] = useState(false),
    [audio, setAudio] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [doc, setDoc] = useState<string>();
  const busy = !!pending;
  const data = useRef<View | undefined>(undefined),
    field = useRef(""),
    dictated = useRef(false),
    active = useRef<Conversation | DeviceVoice | null>(null),
    chosen = useRef<string[]>([]),
    reading = useRef<HTMLAudioElement | null>(null),
    sound = useRef(false),
    source = useRef<string | undefined>(undefined),
    serial = useRef(Promise.resolve()),
    failed = useRef<RequestData | undefined>(undefined),
    speechId = useRef(0);
  const choose = useCallback((ids: string[]) => {
    chosen.current = ids;
    setSelected(ids);
  }, []);
  const write = useCallback((value: string, restored = false) => {
    // Saved drafts contain plain text, without provenance. After a restore
    // require review rather than silently treating a dictation as typed.
    if (restored) dictated.current = true;
    if (!value.trim()) dictated.current = false;
    field.current = value;
    setText(value);
  }, []);
  const stopSound = useCallback(() => {
    speechId.current++;
    setPlaying(false);
    active.current?.interrupt();
    reading.current?.pause();
    window.speechSynthesis?.cancel();
  }, []);
  const stop = useCallback(() => {
    active.current?.stop();
    active.current = null;
    stopSound();
  }, [stopSound]);
  const restoreStopped = useCallback((attempt: Flight) => {
    failed.current = undefined;
    setCanRetry(false);
    setError("");
    setStopped(true);
    setOutgoing(undefined);
    // Keep any text typed while the previous question was being processed.
    const original = attempt.cmd.text;
    if (!field.current) write(original, true);
    else if (field.current !== original) setRecover(original);
  }, [write]);
  const stopRequest = useCallback(() => {
    const attempt = flight.current;
    if (!attempt || attempt.cancellation) return;
    stop();
    const msg = attempt.sent;
    if (!msg) {
      // The preceding autosave still owns the serial queue. Let it finish,
      // but never send this question or lock the editor until the save ends.
      attempt.skipped = true;
      flight.current = null;
      foreground.current = false;
      setPending(undefined);
      restoreStopped(attempt);
      return;
    }
    if (!msg.chatId || msg.revision === undefined) return;
    setStopping(true);
    setError("");
    const cancel: CancelRequest = { op: "cancel", chatId: msg.chatId, requestId: msg.requestId, revision: msg.revision };
    // Stop travels independently of the queue. Keep the original connection
    // until the server confirms the outcome, including an already saved reply.
    attempt.cancellation = request(cancel, AbortSignal.timeout(6000))
      .then(async r => {
        const result: CancelResult = await r.json();
        if (result.cancelled !== true && !(result.cancelled === false && result.view?.chatId === msg.chatId))
          throw Error("Нет подтверждения остановки.");
        attempt.controller.abort();
        return result;
      })
      .catch(() => {
        if (flight.current === attempt) {
          attempt.cancellation = undefined;
          setStopping(false);
          setError("Сервер не подтвердил остановку. Нажмите «Стоп» ещё раз.");
        }
        return undefined;
      });
  }, [restoreStopped, stop]);
  const speak = useCallback(
    async (text: string, brief = false) => {
      stopSound();
      const run = speechId.current;
      if(!brief)setPlaying(true);
      const local = window.speechSynthesis?.getVoices().find((v) => v.localService && /^ru/i.test(v.lang));
      const conversation = brief ? active.current : null;
      if (!brief && active.current) active.current.stop();
      const chunks = text.match(/[\s\S]{1,400}(?:\s|$)|[\s\S]{1,400}/g) || [];
      try {
        for (const chunk of chunks) {
          if (run !== speechId.current || document.hidden) return;
          if (local) {
            const line = new SpeechSynthesisUtterance(chunk);
            line.lang = "ru-RU";
            line.voice = local;
            if (conversation) {
              conversation.say(line);
              return;
            }
            await new Promise<void>((resolve) => {
              line.onend = () => resolve();
              line.onerror = () => resolve();
              window.speechSynthesis.speak(line);
            });
          } else {
            const blob = await (await request({ op: "tts", text: chunk })).blob();
            if (run !== speechId.current) return;
            const url = URL.createObjectURL(blob);
            const player = (reading.current = new Audio(url));
            const release = () => URL.revokeObjectURL(url);
            for (const event of ["pause","ended","error"]) player.addEventListener(event, release, { once: true });
            if (conversation) {
              conversation.playAudio(player, chunk);
              return;
            }
            await player.play();
            await new Promise<void>((resolve) => {
              player.onended = () => resolve();
              player.onpause = () => resolve();
            });
          }
        }
      } catch (e) {
        setError((e as Error).message);
        conversation?.resumeIfWaiting();
      } finally { if (speechId.current===run) setPlaying(false); }
    },
    [stopSound],
  );
  const execute = useCallback(
      async (cmd: Command, repeat?: RequestData, attempt?: Flight) => {
        const v = data.current;
        const msg = repeat ?? { cmd, chatId: v?.chatId, revision: v?.revision, requestId: operationId() };
        if (repeat && repeat.chatId && repeat.chatId!==v?.chatId) return;
        if (cmd.op === "draft") {
          if (!v || (!repeat && cmd.text !== field.current)) return;
          if (cmd.text === v.input) return v;
          setSavingDraft(true);
        }
        try {
          let response: View | DraftAck;
          if (attempt) attempt.sent = msg;
          try {
            const signal = attempt && AbortSignal.any([attempt.controller.signal, AbortSignal.timeout(120000)]);
            const result = await request(msg, signal);
            response = await result.json();
          } catch (error) {
            // The original POST can return "stopped" before the cancel POST
            // is acknowledged. Both orders must leave the same editable draft.
            const outcome = await attempt?.cancellation;
            if (!attempt || !outcome) throw error;
            if (outcome.cancelled) {
              restoreStopped(attempt);
              return;
            }
            response = outcome.view;
          }
          if (attempt) {
            flight.current = null;
            setStopping(false);
            setError("");
          }
          let next: View;
          if ("draft" in response) {
            if (!v || cmd.op !== "draft" || response.chatId !== v.chatId ||
                response.revision !== v.revision + 1 || response.input !== cmd.text)
              throw Error("Версия черновика изменилась. Обновите данные.");
            next = { ...v, input: response.input, revision: response.revision };
          } else next = response;
          const changed = next.chatId !== v?.chatId;
          data.current = next;
          setView(next);
          if (cmd.op === "say") setOutgoing(undefined);
          if (changed) setFreshTurn(undefined);
          else if (cmd.op !== "open" && cmd.op !== "draft" && next.turns.at(-1)?.id !== v?.turns.at(-1)?.id)
            setFreshTurn(next.turns.at(-1)?.id);
          failed.current = undefined;
          setCanRetry(false);
          if (cmd.op === "draft" && !changed) return next;
          if (changed || cmd.op === "clear") {
            stop();
            selectAgent("assistant");
            setRecover("");
            write(next.input, true);
            source.current = undefined;
            setDoc(undefined);
            if (v && changed && location.pathname === "/m")
              window.history.replaceState(window.history.state, "", "/m?chat=" + next.chatId);
          } else if (cmd.op === "open" && field.current === v?.input) write(next.input, true);
          const ids = next.items.filter((i) => !i.missing.length).map((i) => i.id);
          if (cmd.op === "say" && /^создай только/i.test(cmd.text)) choose(selectedNumbers(cmd.text, next.items));
          else if (cmd.op === "taskDraft" || (cmd.op === "say" && ((cmd.voice && cmd.session) ||
              next.items.some(i => i.dialogTurn && i.dialogTurn === next.turns.at(-1)?.id)))) {
            // The review button and voice confirmation should cover the same
            // item. Never preselect unrelated drafts from the open chat.
            choose(discussedTasks(v?.items ?? [], next.items).map(i => i.id));
          }
          else
            choose(
              ids.filter(
                (id) => changed || !v?.items.some((i) => i.id === id && !i.missing.length) || chosen.current.includes(id),
              ),
            );
          if (cmd.op === "say" || cmd.op === "confirm") {
            const last = next.turns.at(-1);
            if (!attempt?.cancellation && sound.current && last?.answer && (!cmd.voice || active.current)) {
              const playback = speak(last.spoken || last.answer.slice(0, 250), true);
              // Only a live voice conversation needs to wait before listening again.
              if (active.current) await playback;
            }
          }
          return next;
        } catch (e) {
          failed.current = msg;
          if (v && cmd.op === "confirm" && e instanceof Error && e.message.startsWith("Версия изменилась")) {
            try {
              const res = await request({ cmd: { op: "open", chatId: v.chatId }, requestId: operationId() });
              const current: View = await res.json();
              data.current = current;
              setView(current);
              if (field.current === v.input) write(current.input, true);
              choose([]);
              failed.current = undefined;
              setCanRetry(false);
              setError("Разбор изменился в другом сеансе. Показаны актуальные записи. Проверьте оставшиеся пункты.");
              return;
            } catch {
              // Keep the original operation ID for a safe retry if the refresh also failed.
            }
          }
          setCanRetry(true);
          setError(failureMessage(e, cmd.op));
          // A failed send restores the original text without overwriting a new draft.
          if (cmd.op === "say" && !cmd.voice && !field.current) write(cmd.text, !!cmd.dictated);
          if (!repeat && cmd.op === "say" && cmd.voice) write(joinSpeech(field.current, cmd.text), true);
        } finally {
          if (cmd.op === "draft") setSavingDraft(false);
        }
    },
    [choose, speak, stop, restoreStopped, write, selectAgent],
  );
  const send = useCallback(
    (cmd: Command, repeat?: RequestData) => {
      // Announce the click now, including time spent waiting for a draft revision.
      if (foreground.current) return Promise.resolve(undefined);
      background.current?.abort();
      const visible = cmd.op !== "draft" || !!repeat;
      const attempt: Flight | undefined = cmd.op === "say" ? { cmd, controller: new AbortController() } : undefined;
      if (visible) {
        foreground.current = true;
        setStopped(false);
        setPending(cmd.op);
        if (cmd.op === "say") {
          flight.current = attempt!;
          setRecover("");
          setOutgoing(cmd.text);
          if (!cmd.voice && field.current === cmd.text) write("");
        }
        setSaved(undefined);
        setError("");
      }
      const run = async () => {
        if (attempt?.skipped) return;
        try {
          const v = data.current;
          const refresh = cmd.op === "open" && cmd.chatId === v?.chatId;
          if (v && !repeat && !refresh && field.current !== v.input &&
              cmd.op !== "say" && cmd.op !== "draft" && cmd.op !== "clear") {
            if (!await execute({ op: "draft", text: field.current })) return;
          }
          if (visible) setError("");
          const next = await execute(cmd, repeat, attempt);
          if (next && v && visible) setSaved(cmd.op);
          return next;
        } finally {
          if (visible) {
            flight.current = null;
            setStopping(false);
            foreground.current = false;
            setOutgoing(undefined);
            setPending(undefined);
          }
        }
      };
      const queued = serial.current.then(run);
      serial.current = queued.then(
        () => undefined,
        () => undefined,
      );
      return queued;
    },
    [execute, write],
  );
  useEffect(() => {
    if (!stopped) return;
    const timer = setTimeout(() => setStopped(false), 2200);
    return () => clearTimeout(timer);
  }, [stopped]);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(undefined), 2200);
    return () => clearTimeout(timer);
  }, [saved]);
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    const id = (key: string) => query.get(key) || undefined;
    const start = window.setTimeout(
      () =>
        void send(
          compact ? { op: "open" } : { op: "open", chatId: id("chat"), source: id("source"), task: id("task") },
        ).then((v) => {
          if (v && (id("source") || id("task")))
            requestAnimationFrame(() =>
              document
                .getElementById("turn-" + (id("source") || v.tasks.find((t) => t.id === id("task"))?.source))
                ?.scrollIntoView({ block: "center" }),
            );
        }),
      0,
    );
    const hidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener("visibilitychange", hidden);
    return () => {
      clearTimeout(start);
      document.removeEventListener("visibilitychange", hidden);
      stop();
    };
  }, [send, compact, stop]);
  useEffect(() => {
    if (!view || view.input === text || busy || failed.current) return;
    const timer = setTimeout(() => void send({ op: "draft", text }), 550);
    return () => clearTimeout(timer);
  }, [view, text, send, busy, error]);
  const change = useCallback((cmd: Command) => {
    const leaving=cmd.op==="open" || cmd.op==="new" || cmd.op==="project";
    if(leaving && !foreground.current)stop();
    return send(cmd);
  }, [send, stop]);
  useEffect(()=>{
    const refresh=()=>{
      const v=data.current;
      if(!v || compact || document.hidden || failed.current || active.current || foreground.current || background.current ||
        v.input!==field.current || document.querySelector("dialog[open]"))return;
      // A slow read must never hold up a write or replace a more recent response.
      const controller = new AbortController();
      background.current = controller;
      const timer = setTimeout(() => controller.abort(), 10000);
      const sync=async()=>{
        try{
          const reply=await request({cmd:{op:"open",chatId:v.chatId},requestId:operationId()}, controller.signal);
          const next:View=await reply.json();
          if(controller.signal.aborted || v!==data.current || field.current!==v.input || active.current ||
              document.hidden || document.querySelector("dialog[open]"))return;
          if(next.revision!==v.revision)return;
          if(JSON.stringify(next.tasks)!==JSON.stringify(v.tasks) || JSON.stringify(next.results)!==JSON.stringify(v.results) ||
            JSON.stringify(next.records)!==JSON.stringify(v.records)){
            data.current=next;
            setView(next);
          }
        }catch{/* Keep the draft and retry on the next focus. */}
        finally {
          clearTimeout(timer);
          if (background.current === controller) background.current = null;
        }
      };
      void sync();
    };
    const timer=setInterval(refresh,30000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);background.current?.abort()};
  },[compact]);
  const toggle = async (converse: boolean, task = false) => {
    if (active.current) {
      if (talk || finishingDictation) stop();
      else {
        setFinishingDictation(true);
        active.current.finishDictation();
      }
      return;
    }
    if(!canListen){setError("Распознавание недоступно. Проверьте настройки голоса.");return;}
    stopSound();
    setError("");
    setTalk(converse);
    setSpokenCards([]);
    const session = operationId(),
      chat = data.current?.chatId;
    if (!chat) return;

    const token = (end = false) => request({ op: "voice", chat, session, stop: end }).catch(() => undefined);
    const sessionStarted = converse ? token() : Promise.resolve(undefined);
    const Voice = serverSpeech ? Conversation : DeviceVoice;
    let discussed: Card[] = [];
    const mic: Conversation | DeviceVoice = new Voice({
      dictation: !converse,
      phase: setPhase,
      notice: setError,
      stopped: () => {
        if (active.current !== mic) return;
        active.current = null;
        setSpokenCards([]);
        setTalk(false);
        setFinishingDictation(false);
        if (converse) void token(true);
      },
      heard: async (line: string) => {
        if (active.current !== mic || data.current?.chatId !== chat) return;
        if (!converse) {
          // Add the intent only after actual speech. A refused mic or silence must leave no task.
          if (!line.trim()) return;
          dictated.current = true;
          const leadOnly = field.current.trim().toLowerCase() === taskLead.trim().toLowerCase();
          if (leadOnly || (task && !field.current.trim())) write(taskDictation(line));
          else write(joinSpeech(field.current, line));
          return;
        }
        if (/^прочитай (?:весь ответ|полностью|ответ полностью)[.!]?$/i.test(line)) {
          const text = data.current?.turns.at(-1)?.answer;
          if (text) await speak(text);
          return;
        }
        if (voiceConfirm.test(line.trim())) {
          const ids = confirmableSpeech(discussed, data.current?.items ?? [], chosen.current);
          if (!ids.length) {
            setError("Проверьте черновики. Подтвердите нужные карточки кнопкой.");
            return;
          }
          if (!(await sessionStarted) || active.current !== mic) {
            setError("Голосовая сессия недоступна. Подтвердите кнопкой.");
            return;
          }
          discussed = [];
          setSpokenCards([]);
          await send({ op: "confirm", ids, phrase: line, voice: true, session });
        } else {
          void token();
          const before = data.current?.items ?? [];
          discussed = [];
          setSpokenCards([]);
          const next = await send({ op: "say", text: line, voice: true, session, document: source.current, agent: activeAgent.current });
          if (next && active.current === mic && next.chatId === chat) {
            discussed = discussedTasks(before, next.items);
            setSpokenCards(discussed);
          }
        }
      },
    });
    if (converse && canSpeak) {
      setAudio(true);
      sound.current = true;
    }
    active.current = mic;
    await mic.start();
  };
  return {
    services, checking, checkServices, canListen, canSpeak, secure, pack, serverSpeech, voiceOutput, online, playing, installing,
    installPack:async()=>{
      setInstalling(true);
      try {
        if(!await installSpeechPack())setError("Не удалось установить русский язык. Проверьте настройки браузера.");
        await checkServices();
      } finally {setInstalling(false)}
    },
    view,
    agent,
    selectAgent,
    text,
    write,
    error,
    setError,
    busy,
    pending,
    canStop: pending === "say" && outgoing !== undefined,
    stopRequest,
    stopping,
    stopped,
    recoverable: !!recover,
    recoverRequest: () => {
      if (!recover || foreground.current) return;
      const value = field.current ? recover + "\n" + field.current : recover;
      if (value.length > 80000) {
        setError("Сначала сократите черновик. Вместе с запросом он длиннее 80 000 знаков.");
        return;
      }
      write(value, true);
      setRecover("");
      setError("");
      document.getElementById("director-input")?.focus();
    },
    outgoing,
    freshTurn,
    saved,
    savingDraft,
    canRetry,
    change,
    choose,
    selected,
    talk,
    spokenCards: talk && view && confirmableSpeech(spokenCards,view.items,selected).length ? spokenCards : [],
    finishingDictation,
    toggle,
    stop,
    phase,
    status: labels[phase],
    audio,
    flip: () => {
      if (audio) stopSound();
      sound.current = !audio;
      setAudio(!audio);
    },
    speak,
    stopSound,
    doc,
    attach: (id?: string) => {
      source.current = id;
      setDoc(id);
    },
    retry: () => {
      const msg = failed.current;
      if (msg) void send(msg.cmd, msg);
      else setError("");
    },
    dismissError: () => {
      failed.current = undefined;
      setCanRetry(false);
      setError("");
    },
    submit: async () => {
      if (busy || (!talk && active.current) || !field.current.trim()) return;
      if (field.current.trim().toLowerCase() === taskLead.trim().toLowerCase() || /^поручи[.,!]?$/iu.test(field.current.trim())) {
        setError("Допишите, что нужно сделать, или нажмите «Диктовка».");
        return;
      }
      const current = data.current;
      if (current && !source.current && /^(?:рюрик[, ]+)?подтверждаю(?: запись)?[.!]?$/iu.test(field.current.trim())) {
        const only = current.items.length === 1 ? current.items[0] : undefined;
        // Only the assignment just presented in this chat is eligible. An
        // edit, a restored chat, another turn or a selection change invalidates it.
        if (!dictated.current && activeAgent.current === "assistant" && freshTurn &&
            freshTurn === current.turns.at(-1)?.id && chosen.current.length === 1 &&
            !/запись/iu.test(field.current)) {
          const discussed = current.items.filter(i => i.kind === "task" && i.dialogTurn === freshTurn &&
            i.assignee && i.assignee !== current.me && i.date && !i.personal);
          const ids = confirmableSpeech(discussed, current.items, chosen.current);
          if (ids.length) {
            const phrase = field.current.trim();
            write("");
            return send({ op: "confirm", ids, phrase });
          }
        }
        // A memory entry still needs to be the only pending item.
        if (!dictated.current && only && (only.kind === "fact" || only.kind === "note") && !only.missing.length &&
            only.projectId === current.projectId && !only.personal && only.source === current.turns.at(-1)?.id &&
            chosen.current.length === 1 && chosen.current[0] === only.id) {
          write("");
          return send({ op: "confirm", ids: [only.id] });
        }
        setError(current.items.length ? "Проверьте нужные пункты в разборе и подтвердите их кнопкой."
          : "Сейчас нет записей для подтверждения. Сначала отправьте текст записи.");
        return;
      }
      const msg = failed.current;
      if (msg?.cmd.op === "say" && !msg.cmd.voice && msg.cmd.text === field.current && msg.cmd.document === source.current) {
        const previous = msg.cmd.agent ?? "assistant";
        if (previous !== activeAgent.current) {
          setError("Нет подтверждения прошлого запроса. «Повторить» отправит его тому же агенту («" + AGENTS[previous].label + "»). Чтобы сменить агента, сначала обновите беседу и проверьте ответ.");
          return;
        }
        return send(msg.cmd, msg);
      }
      return send({ op: "say", text: field.current, document: source.current, agent: activeAgent.current,
        ...(dictated.current ? { dictated: true } : {}) });
    },
  };
}
export type Controller = ReturnType<typeof useChat>;
