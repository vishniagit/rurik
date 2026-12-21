import { describe, expect, it } from "vitest";
import { answer, type Plan } from "@/app/(app)/day/dialog";

const plan:Plan={
  today:"2026-12-31", finished:["Проверить акт"],meetings:[{id:"1",title:"Совещание",time:"11:00",end:"12:00",allDay:false}],
  tasks:["Проверить договор","Согласовать договор"].map((title,i)=>({id:String(i),title,date:"2026-12-31",time:"13:00",high:false,delegated:!!i})),
};
describe("Мой день",()=>{
  it("разделяет диктовку и сохраняет дату при переходе через год",()=>{
    expect(answer("Рюрик, задачи на день: в десять утра проверить акт, затем завтра в 15:30 отправить письмо.",plan).proposal).toEqual({type:"create",items:[
      {title:"Проверить акт",date:plan.today,time:"10:00",high:false},
      {title:"Отправить письмо",date:"2027-01-01",time:"15:30",high:false},
    ]});
  });
  it("меняет время только в открытом черновике",()=>{
    const draft=answer("Срочно проверить акт в 10",plan).proposal;
    expect(answer("Лучше завтра в три часа дня",plan,draft).proposal).toMatchObject({items:[{title:"Проверить акт",high:true,date:"2027-01-01",time:"15:00"}]});
    expect(answer("Отмена",plan,draft).proposal).toBeUndefined();
  });
  it("принимает диктовку списком и понимает день недели",()=>{
    expect(answer("Первое. Сегодня срочно проверить акт. Второе. В понедельник в 12:30 согласовать условия.",plan).proposal).toMatchObject({items:[
      {title:"Проверить акт",high:true,date:plan.today},
      {title:"Согласовать условия",time:"12:30",date:"2027-01-04"},
    ]});
  });
  it("не выбирает задачу при неоднозначности",()=>{
    for(const text of ["Заверши договор","Заверши третью","Готово","Перенеси все на завтра","В 29:70 звонок","Что на сегодня?","Итоги дня"]) {
      expect(answer(text,plan).proposal).toBeUndefined();
    }
  });
  it("понимает номер, поручение и контекст следующего шага",()=>{
    expect(answer("Перенеси вторую на завтра",plan).proposal).toMatchObject({type:"move",task:{id:"1",delegated:true}});
    const id=answer("Что дальше?",plan).focusId;
    expect(answer("Готово",plan,undefined,id).proposal).toMatchObject({type:"done",task:{id:"0"}});
    expect(answer("Готово",{...plan,tasks:plan.tasks.slice(1)},undefined,id).proposal).toBeUndefined();
    expect(answer("Мой день",plan).text).toContain("Совещание");
  });
});
