import { describe,it,expect } from "vitest";
import { chooseDraft, draft, listing } from "@/server/director-telegram/views";
import { privateEvent, splitReply, telegram } from "@/server/director-telegram/transport";
import { MockAgent, getGlobalDispatcher, setGlobalDispatcher } from "undici";
import type { View,Card } from "@/lib/director/types";

const chatId="b6e3082a-3264-445f-984e-f5bd927c0418";
const card:Card={id:"single",n:1,kind:"task",title:"Согласовать договор",assignee:"iv",
  source:"source",quote:"Согласовать договор",personal:false,reason:"Указано в сообщении",direct:true,
  date:"2026-12-29",time:"11:00",missing:[],projectId:null};
const view={chatId,revision:7,people:[{id:"iv",name:"Иван Петров"}],projects:[],chats:[],items:[card]} as unknown as View;
const ts=Math.floor(Date.now()/1000);
const from={id:123,is_bot:false};
const message={date:ts,from,chat:{type:"private",id:123},text:"/tasks"};

describe("Директор в Telegram",()=>{
  it("использует Bot API без переадресации и не возвращает реквизиты в ошибках",async()=>{
    const previous=getGlobalDispatcher();
    const mock=new MockAgent();
    mock.disableNetConnect();
    setGlobalDispatcher(mock);
    try {
      const bot=telegram("testing",undefined,new AbortController().signal);
      const host=mock.get("https://api.telegram.org");
      host.intercept({path:"/bottesting/getUpdates",method:"POST",
        body:JSON.stringify({offset:15,timeout:15,limit:10,allowed_updates:["message","edited_message","callback_query","my_chat_member","chat_member"]})})
        .reply(200,{ok:true,result:[{update_id:15,message}]});
      expect((await bot.updates(15))[0].update_id).toBe(15);
      host.intercept({path:"/bottesting/sendMessage",method:"POST",body:(s:string)=>{
        const parsed=JSON.parse(s);
        return parsed.chat_id==="123" && parsed.text==="План" && parsed.protect_content===true && parsed.link_preview_options?.is_disabled===true;
      }}).reply(200,{ok:true,result:{}});
      await bot.send("123",{text:"План"});
      host.intercept({path:"/bottesting/getUpdates",method:"POST"}).reply(302,"",{headers:{location:"https://example.invalid/mock"}});
      await expect(bot.updates(16)).rejects.toThrow("Нет связи с Telegram");
      host.intercept({path:"/bottesting/getUpdates",method:"POST"}).reply(401,{ok:false,error_code:401,description:"testing"});
      await expect(bot.updates(16)).rejects.toThrow(/^Telegram отклонил токен. Проверьте подключение.$/);
      mock.assertNoPendingInterceptors();
    } finally {
      setGlobalDispatcher(previous);
      await mock.close();
    }
  });
  it("принимает только прямой личный чат, в котором отправитель совпадает с владельцем чата",()=>{
    expect(privateEvent({message},"12345")?.userId).toBe("123");
    for(const override of [{chat:{id:123,type:"group"}},{chat:{id:456,type:"private"}},{forward_origin:{}},
      {via_bot:{}},{sender_chat:{}},{from:{id:123,is_bot:true}},{business_connection_id:"link"}])
      expect(privateEvent({message:{...message,...override}},"12345")).toBeNull();
    expect(privateEvent({edited_message:message},"12345")).toBeNull();
  });
  it("проверяет автора и чат сообщения с кнопкой",()=>{
    const callback_query={id:"1",data:"draft",from,message:{...message,from:{id:12345,is_bot:true}}};
    expect(privateEvent({callback_query},"12345")?.callback).toBe("draft");
    expect(privateEvent({callback_query},"44444")).toBeNull();
    expect(privateEvent({callback_query:{...callback_query,from:{...from,id:987}}},"12345")).toBeNull();
  });
  it("показывает получателя и срок, отклоняет кнопки из чужой беседы и устаревшие подтверждения",()=>{
    const response=draft(view);
    expect(response.text).toContain("Иван Петров");
    expect(response.text).toContain("11:00");
    const button=response.keys![0][0].callback_data;
    expect(Buffer.byteLength(button)).toBeLessThanOrEqual(64);
    expect(chooseDraft(view,button)).toEqual({op:"confirm",ids:["single"]});
    expect(chooseDraft({...view,revision:8},button)).toBeNull();
    expect(chooseDraft({...view,chatId:crypto.randomUUID()},button)).toBeNull();
    expect(chooseDraft({...view,items:[{...card,missing:["Проект"]}]},button)).toBeNull();
    expect(chooseDraft({...view,items:[{...card,choice:"update"}]},button)).toBeNull();
  });
  it("разрешает массовое подтверждение лишь для видимых карточек без неясностей",()=>{
    const more=Array.from({length:5},(_,i)=>({...card,id:String(i),n:i+1}));
    const button="yes:"+chatId+":7:all";
    expect(chooseDraft({...view,items:more},button)).toBeNull();
    expect(chooseDraft({...view,items:more.slice(0,3)},button)?.ids).toEqual(["0","1","2"]);
    expect(chooseDraft({...view,items:[card,{...card,id:"unanswered",n:2,missing:["Дата"]}]},button)).toBeNull();
  });
  it("разделяет текст в пределах Telegram и сохраняет пару суррогатов",()=>{
    const message="а".repeat(3949)+"🙂"+"т".repeat(6000);
    const chunks=splitReply(message);
    expect(chunks.join("")).toBe(message);
    expect(chunks.every(x=>x.length<=4096 && !/[\ud800-\udbff]$/.test(x))).toBe(true);
  });
  it("в проекте видны только свои задачи и поручения выбранного проекта",()=>{
    const v={...view,me:"me",projectId:"mine",tasks:[
      {...card,assignee:"me",projectId:"mine",title:"Личная задача"},
      {...card,assignee:"iv",reviewer:"me",projectId:"mine",title:"Моё поручение"},
      {...card,assignee:"iv",projectId:"mine",title:"Чужая задача"},
      {...card,assignee:"me",projectId:"other",title:"Другой проект"}
    ]} as unknown as View;
    const r=listing(v,"tasks",0);
    expect(r.text).toContain("Моё поручение");
    expect(r.text).toContain("Личная задача");
    expect(r.text).not.toMatch(/Чужая задача|Другой проект/);
  });
})
