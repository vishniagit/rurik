import type { Context, Source } from "@/lib/director/types";
import { shortDate } from "@/lib/director/types";
import { dayKey, addDays } from "@/app/m/dates";
import { persons } from "@/lib/director/plan";

const normalize = (s:string)=>s.toLowerCase().replace(/ё/g,"е");
// Use the same rule for routing and for excluding personal agendas from project materials.
export function agendaRequest(query:string) {
  const q = normalize(query).trim().replace(/[?!. ]+$/,"").replace(/\s+/g," ");
  return /^(?:план на|встречи|мой день|какие встречи|что у меня сегодня|итоги дня|что дальше)(?: |$)/.test(q) ||
    /^(?:что(?: у меня)?|какой план)(?: запланировано)? (?:на )?(?:сегодня|завтра|послезавтра)$/.test(q);
}
const tokens=(q:string)=>normalize(q).match(/[а-яa-z0-9]{3,}/g)??[];
const ignored=new Set(["какие","какой","когда","где","кому","какая","покажи","найди","это","что","для","срок","было","есть","кто","при","проект","проекта","задачи","мне"]);
export function relevance(query:string){
  const terms=[...new Set(tokens(query).filter(w=>!ignored.has(w)).map(w=>w.length>5?w.slice(0,5):w))];
  return (line:string)=>{
    const text=normalize(line);
    return terms.reduce((n,term)=>n+Number(text.includes(term)),0);
  };
}
export function taskBrief(q:string,c:Context,projectId:string|null|undefined,now=new Date()){
  const text=normalize(q);
  if(!/задач|поручени|просроч|на проверке|на контроле|кто отвечает|делегировал|в работе|я поручил/.test(text)||
    /сравни|напиши|подготовь|составь|письм|регламент|из документ|в договор|в файл|решили|с чего|остановились|запомнил|памят/.test(text))return null;
  const today=dayKey(now);
  const target=/послезавтра/.test(text)?addDays(today,2):/завтра/.test(text)?addDays(today,1):/сегодня/.test(text)?today:"";
  const delegated=/я поручил|мои поручения|делегировал|на контроле|на проверке/.test(text);
  const personal=/мои задачи|у меня|мне поручили|для меня/.test(text);
  const late=/просроч|срок прошел/.test(text);
  const review=/на проверке|проверить результат/.test(text);
  const names=new Map(c.people.map(p=>[p.id,p.name]));
  const people=persons(q,c);
  if (people.length>1) return {text:"Уточните исполнителя — "+people.map(p=>p.name).join(" или ")+"?",sources:[]};
  const person=people[0]?.id;
  const projects=new Map(c.projects.filter(p=>!p.archived).map(p=>[p.id,p.name]));
  const rows=c.tasks.filter(t=>
    (projectId===undefined ? (!t.projectId||projects.has(t.projectId)) : t.projectId===projectId) &&
    (t.status==="open"||t.status==="review") &&
    (!person || t.assignee===person) && (!t.personal||t.assignee===c.me&&personal) &&
    (!target||t.date===target)&&(!/без срока/.test(text)||!t.date)&&(!late||t.overdue)&&
    (!review||t.status==="review")&&(!delegated||t.reviewer===c.me)&&(!personal||t.assignee===c.me))
    .sort((a,b)=>Number(b.overdue)-Number(a.overdue)||(a.date||"z").localeCompare(b.date||"z")||a.time.localeCompare(b.time));
  const sources:Source[]=[];
  const lines=rows.slice(0,12).map((t,index)=>{
    const name=t.assignee===c.me?"Я":names.get(t.assignee||"")??"Без исполнителя";
    const prefix=projectId===undefined && t.projectId ? projects.get(t.projectId)+" · " : "";
    sources.push({task:true,id:t.id,projectId:t.projectId,version:1,label:prefix+t.title});
    const status=t.status==="review"?" · на проверке":t.overdue?" · просрочено":"";
    return (index+1)+". "+prefix+t.title+" — "+name+" · "+shortDate(t.date)+(t.time?" "+t.time:"")+status;
  });
  const title=rows.length?"Найдено задач — "+rows.length+(rows.length>12?". Первые 12 по сроку":""):"Открытых задач по этим условиям нет.";
  return {text:[title,...lines].join("\n"),sources};
}
