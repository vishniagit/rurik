/** The URL is never supplied by a browser, a model or a CRM record. */
export const localEnabled = () => process.env.RURIK_LOCAL_LLM==="1";
const base="http://10.77.0.4:8888/v1";
type Message={role:"system"|"assistant"|"user"; content:string};
export class LocalError extends Error {}
let cached:{model:string;until:number}|undefined;

function headers() {
  const token=process.env.RURIK_LLM_TOKEN?.trim();
  return {"Content-Type":"application/json",...(token ? {Authorization:"Bearer "+token} : {})};
}
function statusError(code:number) {
  return new LocalError([401,403].includes(code)?"Сервер 10.77.0.4 требует ключ доступа.":"Локальный API вернул HTTP "+code+". Проверьте модель и параметры сервера.");
}

export async function resolveLocal(force=false) {
  if(!localEnabled()) throw new LocalError("Локальная модель отключена.");
  if(!force && cached && cached.until>Date.now()) return cached;
  const requested=process.env.RURIK_LLM_MODEL?.trim();
  try {
    const r=await fetch(base+"/models",{method:"GET",cache:"no-store",redirect:"error",headers:headers(),signal:AbortSignal.timeout(6000)});
    if(!r.ok && !(requested && [404,405].includes(r.status))) throw statusError(r.status);
    const list:unknown=r.ok?(await r.json()).data:[{id:requested}];
    const models:string[]=Array.isArray(list)?list
      .map(m=>m?.id).filter(name=>typeof name==="string" && name.length>0 && name.length<=300 && !/embed|rerank|whisper|moderation|:cloud|[-/]cloud(?:$|:)/i.test(name)):[];
    const model=requested?models.find(n=>n===requested):models.find(n=>/instruct|chat|qwen/i.test(n))??models[0];
    if(!model)throw new LocalError(requested?"Выбранная модель не загружена на 10.77.0.4.":"В API нет чат-модели. Загрузите модель на 10.77.0.4.");
    cached={model,until:Date.now()+300000};
    return cached;
  } catch(e) {
    cached=undefined;
    if(e instanceof LocalError)throw e;
    throw new LocalError("Нет доступа к 10.77.0.4:8888/v1 из Рюрика. Проверьте WireGuard и доступ из Docker.");
  }
}

export async function localChat(messages:Message[],signal?:AbortSignal) {
  const {model}=await resolveLocal();
  const timeout=AbortSignal.timeout(90000);
  const abort=signal?AbortSignal.any([signal,timeout]):timeout;
  const run=async (json:boolean)=>fetch(base+"/chat/completions",{
    method:"POST",headers:headers(),signal:abort,redirect:"error",cache:"no-store",
    body:JSON.stringify({model,messages,stream:false,temperature:0.15,max_tokens:1000,
      ...(json?{response_format:{type:"json_object"}}:{})}),
  });
  try {
    let r=await run(true);
    if([400,422].includes(r.status)) r=await run(false);
    if(!r.ok)throw statusError(r.status);
    const body=await r.json();
    const text=body.choices?.[0]?.message?.content;
    if(typeof text!=="string"||!text.trim()||body.choices[0].finish_reason==="length")throw new LocalError("Модель не завершила ответ. Сократите запрос.");
    return {text:text.replace(/<think>[\s\S]*?<\/think>/gi,"").trim(),model};
  } catch(e) {
    cached=undefined;
    if(e instanceof LocalError) throw e;
    throw new LocalError(timeout.aborted?"Модель не ответила за 90 секунд.":"Связь с моделью на 10.77.0.4 прервана.");
  }
}
