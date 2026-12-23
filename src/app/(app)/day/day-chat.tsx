"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { ArrowUp, CalendarDays, Check, ChevronRight, Clock3, MessagesSquare, RefreshCw, Trash2, Volume2, VolumeX } from "lucide-react";
import { VoiceButton } from "@/components/voice-input";
import { finishTaskWithResult, moveTaskTo, saveTask, toggleTask } from "@/server/crm-actions";
import { addDays, dayKey, dayTitle } from "@/app/m/dates";
import { answer, change, preview, type Draft, type Plan, type Proposal, type Reply } from "./dialog";
import { Conversation, type VoicePhase } from "./conversation";
import { AudioLines, CircleStop, Ear, Eraser } from "lucide-react";

type Turn = { q:string; a:string };
type Props = { leader?:boolean; reviewCount?:number; plan:Plan; canEdit:boolean; voiceReady:boolean; admin:boolean; local?:boolean; clients?:{id:string;name:string}[] };
type Result = {error?:string; text?:string; turns?:Turn[]; model?:string; drafts?:Draft[]; taskId?:string; action?:string};
const labels:Record<VoicePhase,string>={starting:"Включаю микрофон",listening:"Слушаю",talking:"Слышу вас",recognizing:"Распознаю речь",thinking:"Обдумываю",speaking:"Отвечаю",off:"Начать разговор"};
async function request(op:string,clientId:string,q?:string,signal?:AbortSignal):Promise<Result>{
  const res=await fetch("/api/day",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({op,clientId:clientId||undefined,q}),signal});
  const json=await res.json() as Result;
  if(!res.ok)throw new Error(json.error||"Ошибка локального сервера.");
  return json;
}

export function DayChat({leader=false, reviewCount=0, plan, canEdit, voiceReady, admin, local=false, clients=[]}:Props) {
  const { today,tasks,meetings,finished } = plan;
  const [history,setHistory] = useState<Turn[]>([]);
  const [pending,setPending] = useState<Proposal>();
  const [input,setInput] = useState("");
  const [audio,setAudio] = useState(false);
  const [recording,setRecording] = useState(false);
  const [notice,setNotice] = useState("");
  const [personal,setPersonal] = useState(false);
  const [busy,start] = useTransition();
  const [useModel,setUseModel]=useState(local);
  const [phase,setPhase]=useState<VoicePhase>("off");
  const [model,setModel]=useState("");
  const [clientId,setClientId]=useState("");
  const [loading,setLoading]=useState(local);
  const [question,setQuestion]=useState("");
  const [forget,setForget]=useState(false);
  const [voiceConfirm,setVoiceConfirm]=useState(false);
  const [retry,setRetry]=useState(0);
  const conversation=useRef<Conversation|null>(null);
  const dispatch=useRef<(text:string)=>Promise<void>>(async()=>{});
  const inflight=useRef<AbortController|null>(null);
  const active=phase!=="off";
  const lock = useRef(false);
  const focusId = useRef<string | undefined>(undefined);
  const confirmBox = useRef<HTMLFormElement>(null);
  const log = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const total = tasks.length+finished.length;
  const tomorrow = addDays(today,1);
  const intro = tasks.length ? "На сегодня открыто задач: " + tasks.length + ". Начать предлагаю с «" + tasks[0].title + "»." : "Какие дела запланируем на сегодня?";
  const disabled = busy || recording || !!question || loading || phase==="recognizing" || phase==="talking";
  useEffect(()=>{
    if(!local)return;
    const controller=new AbortController();
    const {signal}=controller;
    void request("history",clientId,undefined,signal).then(r=>{
      if(!signal.aborted)setHistory(r.turns??[]);
    }).catch(e=>{if(!signal.aborted)setNotice(e.message);}).finally(()=>{if(!signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[local,clientId]);
  useEffect(()=>{
    if(!local)return;
    const controller=new AbortController();
    void request("status","",undefined,controller.signal).then(r=>{
      if(!controller.signal.aborted)setModel(r.model??"");
    }).catch(e=>{if(!controller.signal.aborted){setModel("");setNotice(e.message);}});
    return ()=>controller.abort();
  },[local,retry]);
  useEffect(()=>{
    window.speechSynthesis?.getVoices();
    const refresh = () => { if (!document.hidden && dayKey(new Date())!==today) router.refresh(); };
    const timer = setInterval(refresh,60000);
    document.addEventListener("visibilitychange",refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[router,today]);
  useEffect(()=>{
    return ()=>{
      window.speechSynthesis?.cancel();
      conversation.current?.stop();
      inflight.current?.abort();
    };
  },[]);
  useEffect(()=>{ if (log.current) log.current.scrollTop=log.current.scrollHeight; },[history,pending?.type,question]);
  useEffect(()=>{
    if (pending?.type) confirmBox.current?.scrollIntoView({block:"nearest"});
  },[pending?.type]);

  function speak(text:string) {
    const synth = window.speechSynthesis;
    const voice = synth?.getVoices().find(v=>v.localService && /^ru[-_]/i.test(v.lang));
    if (!voice) {
      setNotice("Для озвучивания установите русский голос в системе и повторите попытку. Текст доступен в чате.");
      setAudio(false);
      return;
    }
    synth.cancel();
    const line = new SpeechSynthesisUtterance(text.slice(0,1200));
    line.voice=voice;
    line.lang="ru-RU";
    line.onerror = e => { if (!["interrupted","canceled"].includes(e.error)) setNotice("Не удалось озвучить ответ."); };
    if(conversation.current)conversation.current.say(line);
    else synth.speak(line);
  }

  function respond(q:string,reply:Reply) {
    focusId.current=reply.focusId;
    setHistory(prev=>[...prev.slice(-29),{q,a:reply.text}]);
    setPending(reply.proposal);
    if(audio||conversation.current) speak(reply.text);
  }

  function quick(text:string) {
    const q=text.trim();
    if (!q || lock.current) return;
    setInput("");
    setNotice("");
    if (dayKey(new Date())!==today) {router.refresh(); return;}
    if (pending && !/^(?:отмена|отмени|отменить|нет|не надо)[.!]?$/i.test(q) && pending.type!=="create" && pending.task.delegated) {
      setPending({...pending,note:q});
      return;
    }
    const reply=answer(q,plan,pending,focusId.current);
    if (reply.proposal && !canEdit) return respond(q,{text:"Вашей роли доступен только просмотр."});
    if (pending && !/^отмен(а|и|ить)[.!]?$|^(нет|не надо)[.!]?$/i.test(q)) {
      if(!reply.proposal) reply.proposal=pending;
      else if(reply.proposal.type!==pending.type || pending.type!=="create") return respond(q,{text:"Сначала подтвердите или отмените текущее изменение.",proposal:pending});
    }
    respond(q,reply);
  }

  async function send(text:string,fromVoice=false) {
    const q=text.trim();
    if(!q||lock.current||inflight.current||loading)return;
    if(dayKey(new Date())!==today){router.refresh();return;}
    if(fromVoice && pending && /^рюрик[,\s]+подтверждаю[.!]?$/i.test(q)){
      setVoiceConfirm(true);
      return;
    }
    if(!useModel || pending || /^(план на день|встречи|итоги дня|что дальше|готово|отмена|подтверждаю|да|нет)[.!?]?$/i.test(q))return quick(q);
    const controller=new AbortController();
    inflight.current=controller;
    setInput("");setQuestion(q);setNotice("");
    conversation.current?.thinking();
    try {
      const r=await request("ask",clientId,q,controller.signal);
      if(controller.signal.aborted)return;
      if(r.model)setModel(r.model);
      let reply:Reply={text:r.text||"Уточните вопрос."};
      if(canEdit && r.drafts?.length)reply=preview(r.drafts,today);
      if(canEdit && r.taskId && (r.action==="move"||r.action==="done")){
        const t=tasks.find(t=>t.id===r.taskId);
        reply=t?change(r.action,t):{text:"План изменился. Обновите список задач."};
      }
      respond(q,reply);
      conversation.current?.resumeIfWaiting();
    } catch(e) {
      if(controller.signal.aborted)return;
      setInput(q);setModel("");
      setNotice((e instanceof Error?e.message:"Модель недоступна.")+" Можно переключиться на «Команды».");
      conversation.current?.stop();
    } finally {
      if(inflight.current===controller){inflight.current=null;setQuestion("");}
    }
  }
  useEffect(()=>{dispatch.current=text=>send(text,true);});
  useEffect(()=>{
    if(!voiceConfirm || disabled)return;
    const form=confirmBox.current;
    const talk=conversation.current;
    const frame=requestAnimationFrame(()=>{
      setVoiceConfirm(false);
      if(!talk || talk!==conversation.current || !form || form!==confirmBox.current || document.hidden)return;
      if(form.reportValidity())form.requestSubmit();
      else setNotice("Заполните обязательные поля, затем подтвердите.");
    });
    return ()=>cancelAnimationFrame(frame);
  },[voiceConfirm,disabled,pending]);

  function toggleConversation(){
    if(conversation.current){conversation.current.stop();return;}
    window.speechSynthesis?.cancel();
    setNotice("");
    const talk=new Conversation({
      phase:setPhase,
      notice:setNotice,
      heard:text=>dispatch.current(text),
      stopped:()=>{
        if(conversation.current===talk){
          conversation.current=null;
          setVoiceConfirm(false);
          inflight.current?.abort();
        }
      },
    });
    conversation.current=talk;
    void talk.start();
  }
  function confirm() {
    if (!pending || disabled || lock.current || !canEdit) return;
    if (dayKey(new Date())!==today) {router.refresh();return;}
    const action=pending;
    lock.current=true;
    setNotice("");
    start(async()=>{
      let saved=0;
      try {
        if (action.type==="create") {
          for (const draft of action.items) {
            const data=new FormData();
            data.set("title",draft.title.trim());
            data.set("dueDate",draft.date);
            if(clientId && !personal)data.set("clientId",clientId);
            if (admin && personal) data.set("personal","true");
            if(draft.time) data.set("dueTime",draft.time);
            data.set("priority",draft.high?"high":"normal");
            const result=await saveTask(null,data);
            if (!result.ok) {
              setPending({...action,items:action.items.slice(saved)});
              setNotice("Сохранено: "+saved+". "+(result.error ?? "Проверьте название и срок оставшейся задачи."));
              return;
            }
            saved++;
          }
          respond("Сохранить",{text:"Создано задач: "+saved+". "+action.items.map(i=>i.title+" — "+dayTitle(i.date,{day:"numeric",month:"long"})+(i.time?" в "+i.time:"")).join(". ")+"."});
        } else {
          const t=action.task;
          if (!tasks.some(row=>row.id===t.id && row.title===t.title && row.date===t.date && row.time===t.time)) {
            respond("Подтвердить",{text:"Задача изменилась. Выберите её в актуальном списке."});
            return;
          }
          const result=action.type==="move" ? await moveTaskTo(t.id,tomorrow,action.note.trim())
            : t.delegated ? await finishTaskWithResult(t.id,action.note.trim()) : await toggleTask(t.id,true);
          if (!result.ok) {setNotice(result.error ?? "Не удалось изменить задачу.");return;}
          respond("Подтвердить",{text:"«"+t.title+"» "+(action.type==="move"?"перенесена на завтра.":t.delegated?"передана на проверку.":"выполнена.")});
        }
      } catch {
        setPending(undefined);
        setNotice("Нет подтверждения от сервера. Проверьте обновлённый список задач перед повторной записью.");
      } finally {
        lock.current=false;
        router.refresh();
      }
    });
  }

  function edit(index:number,patch:Partial<Draft>) {
    if (pending?.type==="create") setPending({...pending,items:pending.items.map((d,i)=>i===index?{...d,...patch}:d)});
  }

  return <div className="rd">
    <header className="rd-top">
      <div><p>{dayTitle(today)} · МСК</p><h1>Мой день</h1></div>
      <button type="button" disabled={disabled} onClick={()=>start(()=>router.refresh())}><RefreshCw size={16}/>Обновить</button>
    </header>
    <div className="rd-layout">
      <section className="rd-panel rd-chat" aria-label="Диалог о задачах">
        <header><h2><MessagesSquare size={19}/>Чат с Рюриком</h2>
          <button type="button" aria-pressed={audio||active} disabled={disabled||active} onClick={()=>{
            setNotice("");
            if (audio) {window.speechSynthesis?.cancel();setAudio(false);}
            else {setAudio(true);speak(history.at(-1)?.a ?? intro);}
          }}>{audio||active?<Volume2 size={16}/>:<VolumeX size={16}/>}{audio||active?"Озвучка вкл.":"Озвучить"}</button>
        </header>
        {local && <div className="rd-local">
          <div className="rd-mode">
            <button type="button" disabled={active||disabled||!!pending} aria-pressed={useModel} onClick={()=>{setUseModel(true);setNotice("");setRetry(n=>n+1);}}>Локальный ИИ</button>
            <button type="button" disabled={active||disabled||!!pending} aria-pressed={!useModel} onClick={()=>{setUseModel(false);setNotice("");}}>Команды</button>
            <button type="button" title="Очистить память" aria-label="Очистить память" disabled={active||disabled||!!pending} onClick={()=>setForget(!forget)}><Eraser size={16}/></button>
          </div>
          {forget && <div className="rd-erase">Удалить историю текущего диалога?
            <button type="button" disabled={active||disabled} onClick={async()=>{
              setLoading(true);
              try{await request("forget",clientId);setHistory([]);focusId.current=undefined;setForget(false);setNotice("История удалена.");}
              catch{setNotice("Не удалось удалить историю.");}finally{setLoading(false);}
            }}>Удалить</button><button type="button" onClick={()=>setForget(false)}>Отмена</button></div>}
          {useModel && <small>{model||"Проверить подключение — нажмите «Локальный ИИ»"} · 10.77.0.4:8888</small>}
          {!!clients.length && <select aria-label="Контекст клиента" value={clientId} disabled={disabled||active||!!pending} onChange={e=>{
            window.speechSynthesis?.cancel();
            setHistory([]);setLoading(true);setForget(false);setInput("");setNotice("");focusId.current=undefined;setClientId(e.target.value);
          }}>
            <option value="">Мой план · без клиента</option>
            {clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>}
          {canEdit && voiceReady && <div className="rd-talk" data-phase={phase}>
            <button type="button" className="rd-main" disabled={!active&&disabled} onClick={toggleConversation}>
              {active?<CircleStop size={19}/>:<AudioLines size={19}/>}{active?"Завершить разговор":"Начать разговор"}
            </button>
            {active && <span role="status"><i aria-hidden/>{labels[phase]}</span>}
            {phase==="speaking" && <button type="button" onClick={()=>conversation.current?.interrupt()}><Ear size={16}/>Перебить</button>}
          </div>}
          {active && <small>После паузы отправлю фразу. Скажите «Выключи микрофон» для остановки.</small>}
        </div>}
        <div className="rd-log" role="log" ref={log}>
          <div className="rd-answer">{intro}<p>Напишите или скажите, например, «В 10 проверить договор, затем в 15:30 согласовать условия».</p></div>
          {history.map(({q,a},i)=><div className="rd-turn" key={i}><div className="rd-question">{q}</div><div className="rd-answer">{a}</div></div>)}
          {!!question && <div className="rd-turn"><div className="rd-question">{question}</div><div className="rd-answer">Локальная модель отвечает…</div></div>}
        </div>
        {pending && <form ref={confirmBox} className="rd-confirm" onSubmit={e=>{e.preventDefault();confirm();}}>
          <fieldset disabled={disabled}>
            <legend>{pending.type==="create"?"Черновик плана":pending.type==="move"?"Перенос на завтра":"Завершение задачи"}</legend>
            {active && <small>Для подтверждения скажите «Рюрик, подтверждаю» либо нажмите кнопку.</small>}
            {clientId && !personal && pending.type==="create" && <p>Клиент · {clients.find(c=>c.id===clientId)?.name}</p>}
            {pending.type==="create" && admin && <label className="rd-private"><input type="checkbox" checked={personal} onChange={e=>setPersonal(e.target.checked)}/>Личные задачи · видны только мне</label>}
            {pending.type==="create" ? <div className="rd-items">{pending.items.map((item,i)=>{
              const conflict=meetings.find(m=>!m.allDay && item.date===today && item.time && item.time>=m.time && item.time<m.end);
              const duplicate=tasks.some(t=>t.title.toLowerCase()===item.title.trim().toLowerCase() && t.date===item.date) ||
                pending.items.slice(0,i).some(d=>d.title.trim().toLowerCase()===item.title.trim().toLowerCase() && d.date===item.date);
              return <div key={i} className="rd-draft">
                <input aria-label={"Название задачи "+(i+1)} value={item.title} required maxLength={500} onChange={e=>edit(i,{title:e.target.value})}/>
                <div>
                  <input aria-label={"Дата задачи "+(i+1)} type="date" min={today} required value={item.date} onChange={e=>edit(i,{date:e.target.value})}/>
                  <input aria-label={"Время задачи "+(i+1)} type="time" value={item.time} onChange={e=>edit(i,{time:e.target.value})}/>
                  <label><input type="checkbox" checked={item.high} onChange={e=>edit(i,{high:e.target.checked})}/>Важно</label>
                  {pending.items.length>1 && <button type="button" aria-label={"Убрать задачу "+(i+1)} onClick={()=>setPending({...pending,items:pending.items.filter((_,k)=>k!==i)})}><Trash2 size={16}/></button>}
                </div>
                {conflict && <p>В это время встреча «{conflict.title}».</p>}
                {duplicate && <p>Такое дело уже есть в плане. Проверьте, нужна ли копия.</p>}
              </div>;
            })}</div> : <>
              <p>{pending.task.title}</p>
              {pending.task.delegated && <label>{pending.type==="move"?"Причина переноса":"Результат для проверки"}
                <input required minLength={3} maxLength={1500} value={pending.note} onChange={e=>setPending({...pending,note:e.target.value})}/>
              </label>}
            </>}
            <div className="rd-actions"><button type="button" onClick={()=>send("Отмена")}>Отмена</button>
              <button type="submit" className="rd-main">{busy?"Сохраняю…":pending.type==="create"?"Создать · "+pending.items.length:pending.type==="move"?"Перенести на завтра":pending.task.delegated?"На проверку":"Завершить"}</button>
            </div>
          </fieldset>
        </form>}
        {notice && <p role="status" className="rd-notice">{notice}</p>}
        {!pending && <div className="rd-quick">{["План на день","Что дальше?",...(leader?[]:["Встречи"]),"Итоги дня"].map(q=>
          <button key={q} type="button" disabled={disabled} onClick={()=>send(q)}>{q}</button>)}</div>}
        <form className="rd-compose" onSubmit={e=>{e.preventDefault();if(!disabled)send(input);}}>
          <textarea aria-label="Сообщение Рюрику" placeholder={pending && pending.type!=="create" && pending.task.delegated?"Продиктуйте результат или причину…":"Спросите о плане или запишите дело…"} rows={2}
            maxLength={5000} disabled={disabled} value={input} onChange={e=>setInput(e.target.value)}
            onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();send(input);}}}/>
          <div>
            {active ? <small>Микрофон включён</small> : canEdit && voiceReady ? <VoiceButton label="Говорить" endpoint="/api/inbox/voice" className="rd-mic" disabled={busy||!!question||loading}
              onBusyChange={b=>{setRecording(b);if(b)window.speechSynthesis?.cancel();}}
              onText={text=>send([input,text].filter(Boolean).join(" "))}/> :
              <small>{canEdit?"Распознавание голоса не установлено":"Только просмотр"}</small>}
            <button type="submit" className="rd-main" disabled={disabled||!input.trim()} aria-label="Отправить"><ArrowUp size={19}/></button>
          </div>
        </form>
        <small className="rd-foot">{local?"Память ИИ · 20 обменов, 7 дней с последнего запроса.":"Диалог хранится до закрытия страницы."} Изменения — только после подтверждения.</small>
      </section>
      <aside className="rd-panel rd-agenda">
        <header><h2>План на день</h2><Link href={leader?"/m/tasks":"/tasks"}>Все задачи<ChevronRight size={15}/></Link></header>
        {leader && reviewCount>0 && <section aria-label="Главное">
          <Link className="rd-return" href="/m/tasks?seg=delegated">Проверить выполненные поручения: {reviewCount}<ChevronRight size={15}/></Link>
        </section>}
        <div className="rd-progress"><span>Выполнено сегодня</span><strong>{finished.length} из {total}</strong>
          <progress aria-label="Выполнено сегодня" value={finished.length} max={total||1}/></div>
        {tasks.length ? <ol>{tasks.map((t,i)=><li key={t.id}>
          <b>{i+1}</b><div><p>{t.title}</p>
            <small>{t.date<today?"Просрочено · "+dayTitle(t.date,{day:"numeric",month:"short"}):t.time||"Сегодня"}{t.high?" · Важно":""}{t.delegated?" · Поручение":""}</small>
            {canEdit && <div className="rd-row"><button type="button" disabled={!!pending||disabled}
              onClick={()=>respond("Завершить №"+(i+1),change("done",t))}><Check size={14}/>Готово</button>
              <button type="button" disabled={!!pending||disabled} onClick={()=>respond("Перенести №"+(i+1),change("move",t))}><Clock3 size={14}/>На завтра</button></div>}
          </div></li>)}</ol> : <p className="rd-empty">На сегодня открытых задач нет.</p>}
        {finished.length>0 && <details><summary>Завершено · {finished.length}</summary>{finished.map((title,i)=><p key={i}>{title}</p>)}</details>}
        {!leader && <>
        <header><h2><CalendarDays size={18}/>Встречи</h2><Link href={"/calendar?view=day&date="+today}>Календарь<ChevronRight size={15}/></Link></header>
        {meetings.length ? meetings.map(m=><div className="rd-event" key={m.id}><b>{m.time}</b>{m.title}</div>) : <p className="rd-empty">Встреч на сегодня нет.</p>}
        </>}
        {admin && !leader && <Link className="rd-return" href="/m">Кабинет руководителя<ChevronRight size={15}/></Link>}
      </aside>
    </div>
  </div>;
}
