import { afterEach, expect, it, vi } from "vitest";
import { DeviceVoice, speechPack } from "@/app/m/director/device-voice";
import { parse } from "@/lib/director/plan";
import type { Context, Entry, WorkTask } from "@/lib/director/types";
import { agendaRequest, relevance, taskBrief } from "@/server/director/brief";
import { reply } from "@/server/director/reply";

const now = new Date("2026-12-26T21:05:00Z");
const base: WorkTask = {
  id: "own", title: "Звонок", status: "open", overdue: false, projectId: null,
  assignee: "me", reviewer: null, personal: false, time: "09:00", date: "2026-12-27",
};
const ctx: Context = {
  me:"me", projectId:null, topic:null, records:[],
  people:[{id:"me",name:"Денис"},{id:"iv",name:"Иван Петров"}],
  projects:[{id:"p",name:"Склад",goal:"",aliases:[],createdBy:"me",members:{},clientId:null,dealId:null,archived:false}],
  tasks:[
    base,
    {...base,id:"late",title:"Контракт",date:"2026-12-25",overdue:true,projectId:"p"},
    {...base,id:"review",title:"Отчёт",date:"2026-12-28",assignee:"iv",reviewer:"me",projectId:"p",status:"review"},
    {...base,id:"hidden",title:"Личное Ивана",assignee:"iv",personal:true},
    {...base,id:"closed",title:"Готово",status:"done"},
  ],
};
afterEach(()=>{
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});
it("считает сроки по Москве, отбирает исполнителя и оставляет ссылку на исходный проект",()=>{
  expect(taskBrief("Мои задачи на сегодня",ctx,undefined,now)?.sources.map(t=>t.id)).toEqual(["own"]);
  expect(taskBrief("Какие задачи на завтра у Ивана?",ctx,undefined,now)?.sources).toEqual([
    expect.objectContaining({id:"review",projectId:"p",task:true})
  ]);
  expect(taskBrief("Что просрочено?",ctx,"p",now)?.sources.map(t=>t.id)).toEqual(["late"]);
  expect(taskBrief("Что на проверке?",ctx,null,now)?.sources).toHaveLength(0);
  expect(taskBrief("Напиши письмо о задачах",ctx,null,now)).toBeNull();
});
it("отличает личное расписание от вопросов по файлам и поручениям",()=>{
  for(const q of ["Что у меня на завтра?", "Что на послезавтра", "Какой план на сегодня?", "План на завтра"]) {
    expect(agendaRequest(q)).toBe(true);
    const parsed=parse(q,ctx,[],0,"preview",now);
    expect(parsed.items).toHaveLength(0);
    expect(parsed.questions).toHaveLength(1);
  }
  for(const q of ["Что у меня на завтра в договоре?", "Какие задачи у Ивана на завтра?", "Напиши план на завтра"]) {
    expect(agendaRequest(q)).toBe(false);
  }
});
it("при запросе задач использует московскую дату сообщения",async()=>{
  const result=await reply("Какие задачи у Ивана на завтра?",ctx,undefined,now);
  expect(result.sources.map(t=>t.id)).toEqual(["review"]);
});
it("в общем чате видны открытые задачи, в проекте только задачи проекта",async()=>{
  const all=await reply("Покажи задачи",ctx,undefined);
  expect(all.sources.map(t=>t.id)).toEqual(["late","own","review"]);
  const scoped=await reply("Покажи задачи",{...ctx,projectId:"p"},undefined);
  expect(scoped.sources.map(t=>t.id)).toEqual(["late","review"]);
  expect(scoped.answer).not.toContain("Звонок");
  const sameName={...ctx,people:[...ctx.people,{id:"second",name:"Иван Фёдоров"}]};
  expect(taskBrief("Задачи Ивана",sameName,undefined)?.text).toContain("Уточните исполнителя");
});
it("вопросы без знака вопроса не становятся действиями",()=>{
  for (const q of ["Задачи на завтра", "Мои поручения", "Что на проверке", "Мои задачи"]) {
    const plan=parse(q,ctx,[],0,"u",now);
    expect(plan.questions).toHaveLength(1);
    expect(plan.items).toHaveLength(0);
  }
});
it("без модели находит подтверждённый фрагмент и не подмешивает другие материалы",async()=>{
  vi.stubEnv("RURIK_LOCAL_LLM","0");
  const score=relevance("Какие условия поставки?");
  expect(score("Условия поставки изменились")).toBeGreaterThan(score("Условия оплаты"));
  const doc={id:"a",projectId:"p",title:"Приложение.pdf",body:"Поставка в среду",kind:"file",status:"confirmed",version:1} as Entry;
  const other={...doc,id:"b",body:"Поставка в пятницу"};
  const result=await reply("Когда поставка?",{...ctx,projectId:"p",records:[doc,other],document:doc},undefined);
  expect(result.answer).toContain("среду");
  expect(result.answer).not.toContain("пятницу");
  expect(result.sources.map(s=>s.id)).toEqual(["a"]);
});
it("закрывает голосовой режим при отсутствии локального распознавания",async()=>{
  const start=vi.fn();
  const events={phase:vi.fn(),notice:vi.fn(),stopped:vi.fn(),heard:vi.fn()};
  vi.stubGlobal("document",new EventTarget());
  vi.stubGlobal("window",Object.assign(new EventTarget(),{SpeechRecognition:class {start=start}}));
  expect(await speechPack()).toBe("unavailable");
  await new DeviceVoice(events).start();
  expect(start).not.toHaveBeenCalled();
  expect(events.stopped).toHaveBeenCalledTimes(1);
});
it("принимает диктовку только на устройстве и останавливается по команде",async()=>{
  vi.useFakeTimers();
  const events={phase:vi.fn(),notice:vi.fn(),stopped:vi.fn(),heard:vi.fn(async()=>{})};
  const active:Offline[]=[];
  class Offline {
    static available=vi.fn(async()=> "available");
    get processLocally(){return this.local}
    set processLocally(v:boolean){this.local=v}
    local=false;
    lang="";
    start(){ active.push(this); }
    abort(){}
    onresult?: (e:unknown)=>void;
    onend?: ()=>void;
    say(text:string){this.onresult?.({results:[[{transcript:text}]]});this.onend?.();}
  }
  vi.stubGlobal("window",Object.assign(new EventTarget(),{SpeechRecognition:Offline}));
  vi.stubGlobal("document",new EventTarget());
  const mic=new DeviceVoice(events);
  await mic.start();
  expect(active[0].processLocally).toBe(true);
  expect(active[0].lang).toBe("ru-RU");
  active[0].say("Проверить договор");
  await vi.advanceTimersByTimeAsync(300);
  expect(events.heard).toHaveBeenCalledWith("Проверить договор");
  active[1].say("Рюрик, выключи микрофон.");
  expect(events.heard).toHaveBeenCalledTimes(1);
  expect(events.stopped).toHaveBeenCalledTimes(1);
  expect(vi.getTimerCount()).toBe(0);
});
