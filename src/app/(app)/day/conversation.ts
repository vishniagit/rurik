/** The mic is scoped to one visible page and one explicit conversation. */
export type VoicePhase="starting"|"listening"|"talking"|"recognizing"|"thinking"|"speaking"|"off";
type Events={
  dictation?:boolean;
  phase:(phase:VoicePhase)=>void;
  heard:(text:string)=>Promise<void>;
  notice:(message:string)=>void;
  stopped:()=>void;
};

export function wav(frames:Float32Array[],rate:number) {
  const size=frames.reduce((n,f)=>n+f.length,0)*2;
  const bytes=new ArrayBuffer(size+44);
  const view=new DataView(bytes);
  const tag=(i:number,s:string)=>{for(let k=0;k<s.length;k++) view.setUint8(i+k,s.charCodeAt(k));};
  tag(0,"RIFF");view.setUint32(4,size+36,true);tag(8,"WAVEfmt ");view.setUint32(16,16,true);
  view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,rate,true);
  view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  tag(36,"data");view.setUint32(40,size,true);
  let p=44;
  for(const frame of frames) for(const n of frame) {
    view.setInt16(p,Math.round(Math.max(-1,Math.min(1,n))*32767),true);p+=2;
  }
  return new Blob([bytes],{type:"audio/wav"});
}

export class Conversation {
  private stream?:MediaStream;
  private ctx?:AudioContext;
  private node?:AudioWorkletNode;
  private request?:AbortController;
  private mode:VoicePhase="off";
  private buffer:Float32Array[]=[];
  private speech=0;
  private silence=0;
  private noise=0.003;
  private quietUntil=0;
  private deadline=0;
  private timer?:ReturnType<typeof setInterval>;
  private closed=false;
  private utterance?:SpeechSynthesisUtterance;
  private audio?:HTMLAudioElement;
  private echo='';
  private interrupted=false;
  private pending=Promise.resolve();
  private backlog=0;
  private finishing=false;
  constructor(private events:Events) {}

  private phase(next:VoicePhase) {
    if(this.closed) return;
    this.mode=next;
    this.events.phase(next);
  }
  private hidden=()=>{if(document.hidden)this.stop();};
  private end=()=>this.stop();
  async start() {
    this.phase("starting");
    document.addEventListener("visibilitychange",this.hidden);
    window.addEventListener("pagehide",this.end);
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.AudioContext || !window.AudioWorkletNode) {
      this.events.notice("Для разговора нужен современный браузер с микрофоном на HTTPS или localhost.");
      this.stop();return;
    }
    try {
      const ctx=this.ctx=new AudioContext();
      await ctx.resume();
      if(this.closed) return;
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});
      if(this.closed) {stream.getTracks().forEach(t=>t.stop());return;}
      this.stream=stream;
      stream.getAudioTracks().forEach(t=>t.addEventListener("ended",this.end));
      await ctx.audioWorklet.addModule("/rurik-voice.js");
      if(this.closed) return;
      const node=this.node=new AudioWorkletNode(ctx,"rurik-frames",{numberOfOutputs:0});
      node.port.onmessage=e=>this.frame(e.data);
      ctx.createMediaStreamSource(stream).connect(node);
      this.timer=setInterval(()=>{
        if(this.mode==="listening"&&Date.now()>this.deadline) {
          this.events.notice("Разговор завершён после двух минут тишины.");
          this.stop();
        }
      },1000);
      this.listen();
    } catch {
      if(!this.closed) this.events.notice("Не удалось запустить микрофон. Проверьте разрешение на запись и обновите страницу.");
      this.stop();
    }
  }
  listen(delay=0) {
    this.quietUntil=Date.now()+delay;
    this.deadline=Date.now()+120000;
    this.buffer=[]; this.speech=0; this.silence=0;
    this.phase("listening");
  }
  thinking() { this.buffer=[]; this.phase("thinking"); }
  resumeIfWaiting() {
    if(!this.closed && this.mode==="thinking")this.listen(220);
  }
  playAudio(audio:HTMLAudioElement,text:string) {
    if(this.closed)return;
    this.audio=audio;this.echo=text;this.buffer=[];this.speech=0;this.quietUntil=Date.now()+300;
    this.phase("speaking");
    const resume=()=>{if(this.audio===audio){this.audio=undefined;this.listen(300)}};
    audio.onended=resume;audio.onerror=resume;
    void audio.play().catch(()=>{this.events.notice("Браузер заблокировал звук.");resume()});
  }
  say(line:SpeechSynthesisUtterance) {
    this.echo=line.text;
    if(this.closed) return;
    this.utterance=line;
    this.buffer=[];this.speech=0;
    this.quietUntil=Date.now()+300;
    this.phase("speaking");
    const resume=()=>{ if(this.utterance===line){ this.utterance=undefined;this.listen(220); } };
    line.onend=resume;
    line.onerror=resume;
    window.speechSynthesis.speak(line);
  }
  interrupt() {
    if(this.mode!=="speaking") return;
    this.utterance=undefined;
    this.audio?.pause();this.audio=undefined;
    window.speechSynthesis?.cancel();
    this.listen(160);
  }
  private frame(f:Float32Array) {
    if(this.closed || document.hidden || Date.now()<this.quietUntil || !["listening","talking","speaking"].includes(this.mode)) return;
    let power=0;
    for(const n of f) power+=n*n;
    const rms=Math.sqrt(power/f.length);
    const speaking=this.mode==="speaking";
    const voiced=rms>Math.max(speaking?0.065:0.012, this.noise*(speaking?7:3));
    this.buffer.push(f);
    if(this.mode!=="talking") {
      if(!voiced && !speaking) this.noise=Math.min(.025,this.noise*.96+rms*.04);
      this.speech=voiced?this.speech+1:Math.max(0,this.speech-2);
      if(this.buffer.length>13)this.buffer.shift();
      if(this.speech<(speaking?8:3))return;
      if(speaking){this.interrupted=true;this.audio?.pause();this.audio=undefined;this.utterance=undefined;window.speechSynthesis?.cancel();}
      this.phase("talking"); this.silence=0;
      return;
    }
    if(voiced){this.speech++;this.silence=0;}else this.silence++;
    if(this.silence<30 && this.buffer.length<1300)return;
    if(this.speech<7){this.listen();return;}
    const blob=wav(this.buffer,this.ctx?.sampleRate??48000);
    if(this.events.dictation){
      // Capture the next phrase while Whisper handles this one. Overlap only a forced boundary.
      const tail=this.silence<30?this.buffer.slice(-18):[];
      this.schedule(blob);this.listen();
      if(tail.length){this.buffer=tail;this.phase("talking");this.speech=tail.length}
      if(this.backlog>=12){this.events.notice("Очередь распознавания заполнена. Заканчиваю текущую диктовку.");this.finishDictation()}
      return;
    }
    this.buffer=[];
    void this.transcribe(blob);
  }
  private schedule(blob:Blob) {
    this.backlog++;
    this.pending=this.pending.then(async()=>{
      if(!this.closed)await this.transcribe(blob);
      this.backlog--;
      if(!this.closed&&!this.backlog&&!this.finishing)this.events.phase(this.mode);
    });
  }
  finishDictation(){
    if(!this.events.dictation||this.closed){this.stop();return}
    if(this.finishing)return;
    this.finishing=true;
    if(this.mode==="talking"&&this.speech>=3)this.schedule(wav(this.buffer,this.ctx?.sampleRate??48000));
    this.phase("recognizing");
    this.stream?.getAudioTracks().forEach(t=>{t.removeEventListener("ended",this.end);t.stop()});
    void this.pending.finally(()=>this.stop());
  }
  private async transcribe(blob:Blob) {
    if(!this.events.dictation)this.phase("recognizing");
    else this.events.phase("recognizing");
    const controller=this.request=new AbortController();
    try {
      const r=await fetch("/api/inbox/voice",{method:"POST",body:blob,headers:{"content-type":"audio/wav"},signal:AbortSignal.any([controller.signal,AbortSignal.timeout(120000)])});
      if(this.closed)return;
      const j=await r.json();
      if(this.closed)return;
      if(!r.ok) {
        this.events.notice(j.error || "Речь не распознана.");
        if(r.status===422){if(!this.events.dictation)this.listen()}else this.stop();
        return;
      }
      const text=String(j.text||"").trim();
      const normalize=(s:string)=>s.toLowerCase().replace(/ё/g,"е").replace(/[^а-яa-z0-9]/g,"");
      const wasInterrupted=this.interrupted; this.interrupted=false;
      if(!text&&this.events.dictation)return;
      if(!text||(normalize(text).length>=6&&normalize(this.echo).includes(normalize(text)))||(wasInterrupted&&/подтверждаю/i.test(text))){this.listen();return;}
      if(/^(?:рюрик[,\s]+)?(?:заверши разговор|закончи разговор|останови разговор|стоп разговор|выключи микрофон)[.!]?$/i.test(text)){this.stop();return;}
      if(!this.events.dictation)this.thinking();
      await this.events.heard(text);
      this.resumeIfWaiting();
    } catch {
      if(!this.closed){this.events.notice("Связь прервалась. Микрофон выключен.");this.stop();}
    }
  }
  stop() {
    if(this.closed)return;
    this.closed=true;
    clearInterval(this.timer);
    this.utterance=undefined;
    this.audio?.pause();this.audio=undefined;
    this.request?.abort();
    window.speechSynthesis?.cancel();
    this.stream?.getTracks().forEach(t=>t.stop());
    if(this.node){this.node.port.onmessage=null;this.node.port.close();this.node.disconnect();}
    if(this.ctx && this.ctx.state!=="closed")void this.ctx.close();
    this.buffer=[];
    document.removeEventListener("visibilitychange",this.hidden);
    window.removeEventListener("pagehide",this.end);
    this.events.phase("off");this.events.stopped();
  }
}
