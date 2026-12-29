import { fetch, FormData } from "undici";
import { z } from "zod";
import { proxyAgent } from "@/lib/integrations/http";

const root = "https://api.telegram.org";
const numberId = z.number().int().positive();
const sender = z.object({ id: numberId, is_bot: z.literal(false), first_name: z.string().optional(), username: z.string().optional() });
const privateChat = z.object({ id: numberId, type: z.literal("private") });
const doc = z.object({ file_id: z.string().min(1), file_name: z.string().max(512).optional(), file_size: numberId.optional() });
const message = z.object({
  chat: privateChat, from: sender, date: numberId, text: z.string().max(4096).optional(),
  document: doc.optional(), voice: doc.extend({ duration: z.number().nonnegative() }).optional(),
  forward_origin: z.unknown().optional(), via_bot: z.unknown().optional(), sender_chat: z.unknown().optional(),
  is_automatic_forward: z.boolean().optional(), business_connection_id: z.string().optional(),
});
const callback = z.object({
  id: z.string(), from: sender, data: z.string().max(64),
  message: z.object({ chat: privateChat, date: numberId, from: z.object({ id:numberId,is_bot:z.literal(true) }) }),
});

export type Event = {
  userId: string; name?: string; at: number; text?: string; document?: z.infer<typeof doc>;
  voice?: z.infer<typeof message>["voice"]; callback?: string; callbackId?: string;
};
export function privateEvent(value: unknown, botId: string): Event | null {
  const update = z.object({message: z.unknown().optional(), callback_query: z.unknown().optional()}).safeParse(value);
  if (!update.success) return null;
  if (update.data.callback_query) {
    const { data: c } = callback.safeParse(update.data.callback_query);
    if (!c || c.message.chat.id !== c.from.id || String(c.message.from.id) !== botId) return null;
    return {userId:String(c.from.id), at:c.message.date, callback:c.data, callbackId:c.id};
  }
  const { data: m } = message.safeParse(update.data.message);
  if (!m || m.chat.id !== m.from.id || m.forward_origin || m.via_bot || m.sender_chat ||
      m.is_automatic_forward || m.business_connection_id) return null;
  const name = [m.from.first_name, m.from.username && "@"+m.from.username].filter(Boolean).join(" · ").slice(0,100) || undefined;
  return {userId:String(m.from.id), name, at:m.date, text:m.text, voice:m.voice, document:m.document};
}

export type Button = {text:string; callback_data:string};
export type Reply = {text:string; keys?:Button[][]; wav?:Uint8Array};
export class BotUnavailable extends Error {
  constructor(public readonly status: number, public readonly delay = 10) {
    super(status===401 || status===404 ? "Telegram отклонил токен. Проверьте подключение." :
      status===409 ? "Бот уже запущен в другом процессе или подключён к webhook." :
      status===429 ? "Telegram временно ограничил запросы. Повторю автоматически." :
      "Нет связи с Telegram. Проверьте подключение и прокси.");
  }
}

export function splitReply(text: string) {
  const chunks: string[]=[];
  let line=text.trim();
  while(line.length>3950){
    const lf=line.lastIndexOf("\n",3950);
    let at=lf>1900 ? lf : 3950;
    if(/[\ud800-\udbff]/.test(line[at-1]))at--;
    chunks.push(line.slice(0,at));
    line=line.slice(at).trimStart();
  }
  if(line)chunks.push(line);
  return chunks;
}

// Never log thrown HTTP errors. The Bot API includes the credential in the URL.
export function telegram(token: string, proxy: string | undefined, signal: AbortSignal) {
  const base = root+"/bot"+token+"/";
  const opts = (ms:number) => ({
    dispatcher:proxyAgent(proxy), signal:AbortSignal.any([signal,AbortSignal.timeout(ms)]),
    redirect:"error" as const,cache:"no-store" as const,
  });
  async function call(method:string,data:object,ms=15000){
    try{
      const response=await fetch(base+method, {
        ...opts(ms),method:"POST",
        ...(data instanceof FormData ? {body:data} : {body:JSON.stringify(data),headers:{"content-type":"application/json"}}),
      });
      const body=z.object({ ok:z.boolean(),result:z.unknown().optional(),error_code:z.number().optional(),
        parameters:z.object({retry_after:z.number().int().positive().optional()}).optional()
      }).parse(await response.json());
      if(!response.ok || !body.ok)throw new BotUnavailable(body.error_code||response.status,body.parameters?.retry_after);
      return body.result;
    } catch(e) { throw e instanceof BotUnavailable ? e : new BotUnavailable(0); }
  }
  return {
    async updates(offset:number) {
      const result=await call("getUpdates",{offset,timeout:15,limit:10,allowed_updates:["message","edited_message","callback_query","my_chat_member","chat_member"]},25000);
      return z.array(z.object({update_id:numberId}).passthrough()).parse(result);
    },
    async groupPeople(id:string) {
      const list=z.array(z.object({status:z.string(),user:z.unknown()})).parse(await call("getChatAdministrators",{chat_id:id}));
      const size=numberId.parse(await call("getChatMemberCount",{chat_id:id}));
      return {list,size};
    },
    async ack(id:string) { await call("answerCallbackQuery",{callback_query_id:id},4500).catch(()=>{}); },
    async send(id:string, reply:Reply) {
      const parts=splitReply(reply.text);
      for(const [index,text] of parts.entries()) {
        await call("sendMessage",{chat_id:id,text,protect_content:true,link_preview_options:{is_disabled:true},
          ...(index===parts.length-1 && reply.keys?.length ? {reply_markup:{inline_keyboard:reply.keys}} : {})});
      }
      if(reply.wav){
        const body=new FormData();
        body.set("chat_id",id);
        body.set("protect_content","true");
        body.set("document",new Blob([new Uint8Array(reply.wav)],{type:"audio/wav"}),"Рюрик.wav");
        await call("sendDocument",body,30000);
      }
    },
    async download(fileId:string, limit:number) {
      const info=z.object({file_path:z.string().regex(/^[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/),file_size:numberId.optional()})
        .parse(await call("getFile",{file_id:fileId}));
      if ((info.file_size||0)>limit) throw new Error("file-size");
      const res=await fetch(root+"/file/bot"+token+"/"+info.file_path,opts(45000)).catch(()=>{throw new BotUnavailable(0)});
      if(!res.ok || !res.body || Number(res.headers.get("content-length"))>limit){
        await res.body?.cancel();
        throw new Error("file-download");
      }
      const chunks:Buffer[]=[];
      let bytes=0;
      for await (const chunk of res.body){
        bytes+=chunk.byteLength;
        if(bytes>limit)throw new Error("file-size");
        chunks.push(Buffer.from(chunk));
      }
      return Buffer.concat(chunks);
    },
  };
}
export type Telegram = ReturnType<typeof telegram>;
