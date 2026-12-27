import { and, desc, eq, inArray, isNull, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { directorChat as chat, directorTurn as turn, directorReceipt as receipt } from "@/db/schema";
import { materialKinds } from "@/lib/director/types";
import { topicMatcher, type TopicHit, type TopicQuery, type SearchResult } from "@/lib/director/topics";
import { access, admin, allowed, context, live } from "./access";

// Recheck the actor, memberships and dependencies on each search. The client never
// receives full text for a previous conversation, or a stale reply to a revoked source.
export async function searchTopics(me:string, request:TopicQuery):Promise<SearchResult>{
  return db.transaction(async tx=>{
    await admin(tx,me);
    const projects=await allowed(tx,me,true);
    const {projectId,section,query,offset}=request;
    if(projectId)access(me,projectId,projects);
    const active=(id:string|null)=>projectId===undefined||id===projectId;
    const wants=(value:TopicHit["kind"])=>section==="all"||section===value;
    const match=topicMatcher(query);
    const hits:TopicHit[]=[];
    let total=0;
    function add(kind:TopicHit["kind"],id:string,projectId:string|null,title:string,body:string,folder="",version?:number){
      const found=match(kind==="message"?"":title+" "+folder,body);
      if(!found || total++<offset || hits.length>=36)return;
      hits.push({kind,id,projectId,title:title.slice(0,200),version,...found});
    }
    if(wants("project"))for(const p of projects)if(active(p.id))
      add("project",p.id,p.id,p.name,p.aliases.join(" ")+" "+p.goal);
    if(section==="project")return {hits,total};
    const c=await context(tx,me,projects,projectId??null,null);
    for(const entry of c.records){
      if(entry.status!=="confirmed"||!active(entry.projectId))continue;
      const kind=entry.folder==="Расшифровки"?"transcript":materialKinds.includes(entry.kind)?"material":"memory";
      if(wants(kind))add(kind,entry.id,entry.projectId,entry.title,entry.body,entry.folder,entry.version);
    }
    if(wants("task")){
      const people=new Map(c.people.map(p=>[p.id,p.name]));
      for(const task of c.tasks)if(active(task.projectId))
        add("task",task.id,task.projectId,task.title,[people.get(task.assignee??""),task.date,task.time].filter(Boolean).join(" · "));
    }
    if(!wants("message"))return {hits,total};
    const ids=projects.map(p=>p.id);
    const scope=projectId===undefined ? or(isNull(chat.projectId),inArray(chat.projectId,ids)) :
      projectId===null ? isNull(chat.projectId) : eq(chat.projectId,projectId);
    const links=await tx.select({turn:receipt.turnId,source:receipt.sourceId,p:receipt.projectId})
      .from(receipt).where(eq(receipt.createdBy,me));
    const hidden=new Set(links.filter(l=>l.p&&!ids.includes(l.p)).flatMap(l=>[l.turn,l.source]));
    // Bound the text held at once even when a user has many long meeting notes.
    const page=64;
    for(let start=0;;start+=page){
      const rows=await tx.select({id:turn.id,query:turn.query,answer:turn.answer,sources:turn.sources,
        projectId:chat.projectId})
        .from(turn).innerJoin(chat,eq(chat.id,turn.chatId))
        .where(and(scope,eq(chat.createdBy,me),isNull(chat.deletedAt),eq(turn.createdBy,me),
          isNull(turn.deletedAt),eq(turn.finished,true),ne(turn.answer,"")))
        .orderBy(desc(turn.createdAt),desc(turn.id)).limit(page).offset(start);
      for(const row of rows){
        if(hidden.has(row.id)||!row.sources.every(s=>live(s,c)))continue;
        add("message",row.id,row.projectId,(row.query||row.answer).slice(0,100),row.query+"\n"+row.answer);
      }
      if(rows.length<page)break;
    }
    return {hits,total};
  });
}
