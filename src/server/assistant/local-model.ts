/** The URL is never supplied by a browser, a model or a CRM record. */
export const localEnabled = () => process.env.RURIK_LOCAL_LLM==="1";
export const localPaused = () => process.env.RURIK_LOCAL_LLM==="paused";
const base="http://10.77.0.4:8888/v1";
type Message={role:"system"|"assistant"|"user"; content:string};
export class LocalError extends Error {}
let cached:{model:string;until:number}|undefined;
let unavailableUntil = 0;

function headers() {
  const token=process.env.RURIK_LLM_TOKEN?.trim();
  return {"Content-Type":"application/json",...(token ? {Authorization:"Bearer "+token} : {})};
}
function statusError(code:number) {
  return new LocalError([401,403].includes(code)?"Сервер 10.77.0.4 требует ключ доступа.":"Локальный API вернул HTTP "+code+". Проверьте модель и параметры сервера.");
}

export async function resolveLocal(force=false, signal?:AbortSignal) {
  signal?.throwIfAborted();
  if(!localEnabled()) throw new LocalError("Локальная модель отключена.");
  if(!force && cached && cached.until>Date.now()) return cached;
  if (!force && unavailableUntil > Date.now()) throw new LocalError("Локальная модель временно недоступна.");
  const requested=process.env.RURIK_LLM_MODEL?.trim();
  try {
    const r=await fetch(base+"/models",{method:"GET",cache:"no-store",redirect:"error",headers:headers(),signal:signal ? AbortSignal.any([signal, AbortSignal.timeout(6000)]) : AbortSignal.timeout(6000)});
    if(!r.ok && !(requested && [404,405].includes(r.status))) throw statusError(r.status);
    const list:unknown=r.ok?(await r.json()).data:[{id:requested}];
    signal?.throwIfAborted();
    const models:string[]=Array.isArray(list)?list
      .map(m=>m?.id).filter(name=>typeof name==="string" && name.length>0 && name.length<=300 && !/embed|rerank|whisper|moderation|:cloud|[-/]cloud(?:$|:)/i.test(name)):[];
    const model=requested?models.find(n=>n===requested):models.find(n=>/instruct|chat|qwen/i.test(n))??models[0];
    if(!model)throw new LocalError(requested?"Выбранная модель не загружена на 10.77.0.4.":"В API нет чат-модели. Загрузите модель на 10.77.0.4.");
    cached={model,until:Date.now()+300000};
    unavailableUntil = 0;
    return cached;
  } catch(e) {
    // Cancelling one turn must not disable the model for the next turn.
    signal?.throwIfAborted();
    cached=undefined;
    unavailableUntil = Date.now()+15000;
    if(e instanceof LocalError)throw e;
    throw new LocalError("Нет доступа к 10.77.0.4:8888/v1 из Рюрика. Проверьте WireGuard и доступ из Docker.");
  }
}

export async function localChat(messages:Message[],signal?:AbortSignal) {
  const {model}=await resolveLocal(false,signal);
  signal?.throwIfAborted();
  const timeout=AbortSignal.timeout(90000);
  const abort=signal?AbortSignal.any([signal,timeout]):timeout;
  const run=async (json:boolean)=>fetch(base+"/chat/completions",{
    method:"POST",headers:headers(),signal:abort,redirect:"error",cache:"no-store",
    body:JSON.stringify({model,messages,stream:false,temperature:0.15,max_tokens:1000,
      ...(json?{response_format:{type:"json_object"}}:{})}),
  });
  try {
    let r=await run(true);
    signal?.throwIfAborted();
    if([400,422].includes(r.status)) r=await run(false);
    if(!r.ok)throw statusError(r.status);
    const body=await r.json();
    signal?.throwIfAborted();
    const text=body.choices?.[0]?.message?.content;
    if(typeof text!=="string"||!text.trim()||body.choices[0].finish_reason==="length")throw new LocalError("Модель не завершила ответ. Сократите запрос.");
    return {text:text.replace(/<think>[\s\S]*?<\/think>/gi,"").trim(),model};
  } catch(e) {
    if(signal?.aborted && signal.reason?.name==="TimeoutError") throw new LocalError("Превышено время ожидания модели.");
    signal?.throwIfAborted();
    cached=undefined;
    if(e instanceof LocalError) throw e;
    throw new LocalError(timeout.aborted?"Модель не ответила за 90 секунд.":"Связь с моделью на 10.77.0.4 прервана.");
  }
}

let probe:Promise<{model:string;ms:number}> | undefined;
/** A successful model listing alone does not mean the model can follow the director's JSON contract. */
export function testLocalModel() {
  if (probe) return probe;
  probe = (async()=>{
    const start = Date.now();
    const signal = AbortSignal.timeout(30000);
    await resolveLocal(true,signal);
    const {model,text}=await localChat([
      {role:"system",content:'Верни только JSON с полями answer и items. В answer укажи только название предмета, в items пустой массив. Никаких действий.'},
      {role:"user",content:'Контрольный пример. На столе лежит карандаш. Какой предмет лежит на столе?'},
    ],signal);
    let response:unknown;
    try { response=JSON.parse(text.replace(/^\x60{3}(?:json)?\s*/i,"").replace(/\s*\x60{3}$/,"")); } catch { response=null; }
    if (!response || typeof response !== "object" || !("answer" in response) ||
      typeof response.answer!=="string" || !/^карандаш[.!]?$/i.test(response.answer.trim()) ||
      !("items" in response) || !Array.isArray(response.items) || response.items.length)
      throw new LocalError("Модель ответила, но не выполнила проверочный запрос. Проверьте формат JSON и выбор чат-модели.");
    return {model,ms:Date.now()-start};
  })().finally(()=>{probe=undefined});
  return probe;
}
