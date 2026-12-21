import { z } from "zod";
import { apiUser } from "@/server/api-auth";
import { discuss, eraseTurns, readTurns } from "@/server/assistant/day-llm";
import { localEnabled, LocalError, resolveLocal } from "@/server/assistant/local-model";
import { redis } from "@/lib/redis";
import { isRole } from "@/lib/auth/permissions";

const body=z.object({op:z.enum(["status","ask","forget","history"]),clientId:z.uuid().optional(),q:z.string().trim().min(1).max(4000).optional()});
function json(value:unknown,status=200) {
  return Response.json(value,{status,headers:{"Cache-Control":"private, no-store"}});
}

export async function POST(req:Request) {
  if(!localEnabled()) return json({error:"Локальный помощник отключён"},404);
  const u=await apiUser(req);
  if(!u) return json({error:"Войдите в Рюрик"},401);
  if(!req.headers.get("content-type")?.startsWith("application/json") ||
     req.headers.get("sec-fetch-site")==="cross-site" || Number(req.headers.get("content-length"))>32768) return json({error:"Неверный запрос"},400);
  const parsed=body.safeParse(await req.json().catch(()=>null));
  if(!parsed.success) return json({error:"Проверьте длину сообщения. До 4000 знаков."},400);
  const {op,clientId,q}=parsed.data;
  const me={id:u.id,role:isRole(u.role)?u.role:"manager"};
  try {
    if(op==="status") {
      const t=await resolveLocal(true);
      return json({model:t.model});
    }
    if(op==="history") return json({turns:await readTurns(me,clientId)});
    if(op==="forget") {await eraseTurns(me,clientId);return json({ok:true});}
    if(!q) return json({error:"Пустой вопрос"},400);
    const rate="ryurik:day:limit:"+me.id+":"+Math.floor(Date.now()/60000);
    const n=await redis().incr(rate);
    if(n===1) await redis().expire(rate,90);
    if(n>24) return json({error:"Много запросов. Повторите через минуту."},429);
    return json(await discuss(me,q,clientId,req.signal));
  } catch(e) {
    return json({error:e instanceof LocalError?e.message:"Не удалось получить данные локального помощника."},503);
  }
}
