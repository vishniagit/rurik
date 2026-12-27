import type { VoicePhase } from "@/app/(app)/day/conversation";

// Never start the network-backed Web Speech recognizer. Use a downloaded
// Russian language pack only when the browser explicitly supports local mode.
type Pack = "available" | "downloadable" | "downloading" | "unavailable";
type Recognition = {
  processLocally: boolean; lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: {results: ArrayLike<ArrayLike<{transcript:string}>>}) => void) | null;
  onend: (() => void) | null;
  onerror: ((e:{error:string})=>void) | null;
  start(): void; stop(): void; abort(): void;
};
type Engine = {
  new(): Recognition;
  available(options: {langs:string[]; processLocally:true}):Promise<Pack>;
  install?(options: {langs:string[]; processLocally:true}):Promise<boolean>;
};
const options = { langs:["ru-RU"], processLocally:true as const };
function engine() {
  const w = window as Window & {SpeechRecognition?:Engine;webkitSpeechRecognition?:Engine};
  const recognizer = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return recognizer && typeof recognizer.available === "function" && "processLocally" in recognizer.prototype ? recognizer : null;
}
export async function speechPack(): Promise<Pack> {
  try {return await engine()?.available(options) ?? "unavailable";} catch {return "unavailable";}
}
export async function installSpeechPack(){
  try {return await engine()?.install?.(options) ?? false;} catch {return false;}
}
type Hooks={dictation?:boolean;phase:(v:VoicePhase)=>void;notice:(s:string)=>void;stopped:()=>void;heard:(text:string)=>Promise<void>};
export class DeviceVoice {
  private current?: Recognition;
  private closed=false;
  private timer?: ReturnType<typeof setTimeout>;
  private quiet?: ReturnType<typeof setTimeout>;
  private mode: VoicePhase="off";
  private media?:HTMLAudioElement;
  private seq=0;
  private finished=false;
  private last=Date.now();
  constructor(private events: Hooks){}
  private phase(v:VoicePhase){this.mode=v;this.events.phase(v)}
  private end=()=>this.stop();
  private hidden=()=>{if(document.hidden)this.stop()};
  async start(){
    this.phase("starting");
    document.addEventListener("visibilitychange",this.hidden);
    window.addEventListener("pagehide",this.end);
    if(await speechPack()!=="available"){
      if(!this.closed)this.events.notice("Нет русской модели распознавания на устройстве.");
      this.stop();return;
    }
    this.listen();
  }
  private again(){
    if(this.closed)return;
    if(this.finished){this.stop();return}
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.listen(),250);
  }
  private listen(){
    if(this.closed || document.hidden || this.finished){this.stop();return;}
    const C=engine();
    if(!C){this.stop();return;}
    try {
      const r=this.current=new C();
      r.processLocally=true;
      if(r.processLocally!==true)throw Error();
      r.lang="ru-RU";r.continuous=false;r.interimResults=false;
      let text="";
      r.onresult=e=>{text=Array.from(e.results).map(row=>row[0].transcript.trim()).join(" ").trim()};
      r.onerror=e=>{
        if(this.closed||e.error==="no-speech")return;
        this.events.notice(e.error==="not-allowed"?"Разрешите доступ к микрофону в браузере.":"Не удалось распознать речь на устройстве.");
        this.stop();
      };
      r.onend=()=>{
        if(this.closed || this.current!==r)return;
        this.current=undefined;
        if(!text){this.again();return;}
        this.last=Date.now();
        clearTimeout(this.quiet);
        if(/^(?:рюрик[, ]+)?(?:стоп разговор|заверши разговор|выключи микрофон)[.!]?$/i.test(text)){this.stop();return;}
        this.phase("thinking");
        void this.events.heard(text).catch(()=>this.events.notice("Не удалось обработать фразу.")).finally(()=>this.resumeIfWaiting());
      };
      this.phase("listening");r.start();
      clearTimeout(this.quiet);
      this.quiet=setTimeout(()=>{this.events.notice("Микрофон выключен после двух минут тишины.");this.stop()},Math.max(1,this.last+120000-Date.now()));
    } catch {this.events.notice("Не удалось включить локальное распознавание.");this.stop()}
  }
  finishDictation(){
    this.finished=true;
    if(!this.current){this.stop();return}
    this.phase("recognizing");
    try{this.current.stop()}catch{this.stop()}
  }
  resumeIfWaiting(){if(this.mode==="thinking"&&!this.closed)this.again()}
  private play(){
    const seq=++this.seq;
    this.phase("speaking");
    return ()=>{if(!this.closed && seq===this.seq){this.seq++;this.media=undefined;this.last=Date.now();this.again()}};
  }
  say(line:SpeechSynthesisUtterance){
    if(this.closed)return;
    line.onend=line.onerror=this.play();window.speechSynthesis.speak(line);
  }
  playAudio(audio:HTMLAudioElement){
    if(this.closed)return;
    this.media=audio;
    const complete=this.play();
    audio.onended=audio.onerror=complete;
    void audio.play().catch(()=>{this.events.notice("Звук заблокирован браузером.");complete()});
  }
  interrupt(){
    if(this.mode!=="speaking"||this.closed)return;
    this.seq++;this.media?.pause();this.media=undefined;window.speechSynthesis?.cancel();
    this.again();
  }
  stop(){
    if(this.closed)return;
    this.closed=true;this.seq++;
    clearTimeout(this.timer);clearTimeout(this.quiet);
    this.current?.abort();this.media?.pause();window.speechSynthesis?.cancel();
    document.removeEventListener("visibilitychange",this.hidden);
    window.removeEventListener("pagehide",this.end);
    this.phase("off");this.events.stopped();
  }
}
