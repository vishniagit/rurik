"use client";
import { useEffect, useRef, useState } from "react";
import { Conversation } from "@/app/(app)/day/conversation";
import { DeviceVoice } from "./device-voice";
import type { Ready } from "./panels";

export function ModelTest({refresh}:{refresh:()=>Promise<void>}) {
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const run=async()=>{
    setBusy(true);
    setMessage("");
    try {
      const r=await fetch("/api/director",{
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({op:"test-model"}),
        redirect:"error",cache:"no-store",signal:AbortSignal.timeout(35000),
      });
      const info=await r.json();
      setMessage(r.ok ? "Контрольная задача решена за "+(info.ms/1000).toLocaleString("ru-RU",{maximumFractionDigits:1})+" с." : info.error);
      if(r.ok)void refresh();
    }catch{ setMessage("Сервер не ответил. Проверьте подключение к локальной сети."); }
    finally{setBusy(false)}
  };
  return <>
    <button disabled={busy} onClick={run}>{busy?"Жду ответ модели…":"Проверить ответ ИИ"}</button>
    <p role="status">{message || "Для проверки используется пример без ваших данных."}</p>
  </>;
}

export function MicTest({h}:{h:Ready}){
  const active=useRef<Conversation|DeviceVoice|null>(null);
  const [recording,setRecording]=useState(false);
  const [message,setMessage]=useState("");
  useEffect(()=>()=>{const mic=active.current;active.current=null;mic?.stop()},[]);
  const run=async()=>{
    if(active.current){ active.current.finishDictation();return; }
    h.stopSound();
    const Engine=h.serverSpeech?Conversation:DeviceVoice;
    let notice="",transcript="";
    const mic:DeviceVoice|Conversation=new Engine({
      dictation:true,
      phase:phase=>{
        if(active.current!==mic)return;
        if(phase==="listening")setMessage("Скажите короткую фразу и нажмите «Готово».");
        if(phase==="recognizing")setMessage("Распознаю пробную запись…");
      },
      heard:async text=>{transcript=(transcript+" "+text).trim();},
      notice:error=>{notice=error},
      stopped:()=>{
        clearTimeout(timer);
        if(active.current!==mic)return;
        active.current=null;
        setRecording(false);
        setMessage(notice||(transcript?"Распознано «"+transcript+"». В чат не добавлено.":"Речь не распознана. Попробуйте ещё раз."));
      },
    });
    active.current=mic;
    setRecording(true);
    setMessage("Включаю микрофон…");
    const timer=setTimeout(()=>{if(active.current===mic)mic.finishDictation()},12000);
    await mic.start();
  };
  if(!h.canListen)return null;
  return <>
    <button aria-pressed={recording} disabled={h.phase!=="off"} onClick={run}>
      {recording?"Готово":"Проверить микрофон"}
    </button>
    <p role="status">{message || "Пробная запись до 12 секунд. Задачи не создаются."}</p>
  </>;
}
