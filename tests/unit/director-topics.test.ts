import { describe, expect, it } from "vitest";
import { hashtags, topicMatcher, topicQuery, validTag } from "@/lib/director/topics";

describe("director topic search",()=>{
  it("finds Cyrillic terms across a folder and a long transcript, after the preview",()=>{
    const hit=topicMatcher("расчет по логистике")("Логистика", "Смета\n"+"текст ".repeat(1200)+"\fПолучен расчёт.");
    expect(hit?.line).toBe(3);
    expect(hit?.excerpt).toContain("расчёт");
    expect(hit?.excerpt.length).toBeLessThan(170);
    expect(topicMatcher("расчет по логистике")("Склад","Есть расчёт")).toBeNull();
  });
  it("matches an exact topic and highlights its line, not a prefix",()=>{
    expect(topicMatcher("#СКЛАД")("","#склады\n#склад")).toMatchObject({line:2});
    expect(topicMatcher("#склад")("","#склад-1 #склады")).toBeNull();
    expect(topicMatcher("#отчет закупки")("Закупки","#отчёт")).toMatchObject({line:1});
  });
  it("keeps the editor, topic chips and search in agreement",()=>{
    const labels=["#Отчёт","#ИТ_план","#2026-ит","#１"];
    expect(hashtags(labels.join(", ")+" #отчет")).toEqual(["#отчет","#ит_план","#2026-ит","#１"]);
    for(const label of labels){
      expect(validTag(label)).toBe(true);
      expect(topicMatcher(label)("",label)?.line).toBe(1);
    }
    for(const bad of ["#-начало","#_тема","#","#"+"в".repeat(51)]){
      expect(validTag(bad)).toBe(false);
      expect(hashtags(bad)).toEqual([]);
    }
  });
  it("rejects foreign ids, extra properties and unbounded input",()=>{
    const form={op:"topics",query:"  смета ",section:"all"};
    expect(topicQuery.parse(form)).toEqual({...form,query:"смета",offset:0});
    for(const args of [{query:" "},{query:"а".repeat(101)},{offset:-1},{projectId:"не-id"},{user:"other"},{section:"mail"}]){
      expect(topicQuery.safeParse({...form,...args}).success).toBe(false);
    }
    expect(topicMatcher("...")("","любой")).toBeNull();
  });
});
