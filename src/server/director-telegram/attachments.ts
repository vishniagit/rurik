import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getSetting } from "@/lib/settings/store";
import { MAX_VOICE_BYTES, MAX_VOICE_SECONDS } from "@/lib/voice/limits";
import { DirectorError, type View } from "@/lib/director/types";
import { transcribe, whisperStatus } from "@/server/telegram/transcribe";
import { upload } from "@/server/director/files";
import { renderSpeech } from "@/server/director/speech";
import type { Event, Telegram, Reply } from "./transport";
import { key } from "./views";

const maxFile=20*1024*1024;

export async function voiceText(v:NonNullable<Event["voice"]>,api:Telegram) {
  if(v.duration>MAX_VOICE_SECONDS || (v.file_size??0)>MAX_VOICE_BYTES)
    throw new DirectorError("Запишите фразу до 3 минут и 9 МБ.");
  const {value}=await getSetting("telegram");
  const st=whisperStatus(value.whisperModel,value.whisperDevice);
  if(!st.model || !st.binary || !st.ffmpeg)throw new DirectorError("На сервере нужен Whisper и FFmpeg. Пока можно написать текстом.");
  const dir=await mkdtemp(join(tmpdir(),"rurik-director-"));
  const file=join(dir,"voice.ogg");
  try{
    await writeFile(file,await api.download(v.file_id,MAX_VOICE_BYTES),{flag:"wx",mode:0o600});
    const text=await transcribe(file,value.whisperModel,value.whisperDevice,{uploadedRecording:true});
    if(!text.trim())throw new Error();
    return text.trim();
  } catch {
    throw new DirectorError("Не удалось распознать речь. Повторите запись или напишите текстом.");
  } finally {await rm(dir,{recursive:true,force:true});}
}

export async function material(file:NonNullable<Event["document"]>,api:Telegram,v:View,id:string,authorized:()=>Promise<boolean>):Promise<Reply>{
  const name=file.file_name;
  if(!name || !/\.(docx|xlsx|pdf|txt)$/i.test(name) || (file.file_size??0)>maxFile)
    return {text:"Поддерживаются PDF, DOCX, XLSX и TXT до 20 МБ."};
  if(!v.records.some(m=>m.id===id)){
    const bytes=await api.download(file.file_id,maxFile);
    if(!await authorized())throw new DirectorError("Привязка отключена.");
    const stream=new Blob([new Uint8Array(bytes)]).stream();
    await upload(v.me,v.chatId,id,name,"Telegram",stream);
  }
  const title=v.projects.find(p=>p.id===v.projectId)?.name||"Общие";
  return {text:"Файл «"+name+"» в разделе «"+title+"». После обработки выберите его в материалах для вопросов.",
    keys:[[key("Материалы","materials")]]};
}

export async function listen(v:View):Promise<Reply>{
  const last=v.turns.at(-1);
  const text=(last?.spoken||last?.answer||"").slice(0,600).trim();
  if(!text)return {text:"В этой беседе пока нет ответа для озвучки."};
  const generated=await renderSpeech(text);
  if(generated)return {text:"Краткая озвучка последнего ответа",wav:generated};
  const port=Number(process.env.RURIK_TTS_PORT);
  if(Number.isInteger(port)&&port>1023&&port<=65535){
    const r=await fetch("http://127.0.0.1:"+port+"/tts",{method:"POST",headers:{"content-type":"application/json"},
      body:JSON.stringify({text,language:"ru"}),redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
    if(r.ok && /^audio\/(?:x-)?wav/i.test(r.headers.get("content-type")||"") && Number(r.headers.get("content-length"))<=12000000){
      const wav=new Uint8Array(await r.arrayBuffer());
      if(wav.length>44 && wav.length<=12000000)return {text:"Краткая озвучка последнего ответа",wav};
    }
  }
  return {text:"Синтез речи на сервере недоступен. Ответ можно прослушать в кабинете, если на устройстве установлен русский голос."};
}
