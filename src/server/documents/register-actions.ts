"use server";

import { revalidatePath } from "next/cache";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { billingDoc, client, document } from "@/db/schema";
import { requireWriter } from "@/lib/auth/session";
import { changeFiling, filingInput, markPaid, STAGES, type Filing } from "@/lib/crm/filing";
import { dayKey } from "@/app/m/dates";
import { clientInScope, clientVisible, ownerScope } from "@/server/scope";
import { logActivity } from "@/server/activity";
import { ensureCategory, ensureClientFolder, hiddenFolderIds } from "./folders";

const target=z.object({source:z.enum(["file","billing"]),id:z.uuid(),revision:z.number().int().nonnegative()});
const request=target.and(z.discriminatedUnion("op",[
  z.object({op:z.literal("edit"),fields:filingInput}),
  z.object({op:z.literal("pay"),paid:z.iso.date()}),
]));
const denied={error:"Документ недоступен"};
function refresh(id?:string|null) {
  for(const path of ["/documents/register","/m/documents","/m","/documents"]) revalidatePath(path);
  if(id) {revalidatePath("/clients/"+id);revalidatePath("/m/clients/"+id);}
}

export async function saveFiling(input:unknown):Promise<{error?:string}> {
  const me=await requireWriter();
  const parsed=request.safeParse(input);
  if(!parsed.success)return {error:"Проверьте тип, статус, дату и сумму. Для копеек укажите не более двух знаков."};
  const data=parsed.data;
  const [owner,hidden]=await Promise.all([ownerScope(me),hiddenFolderIds(me)]);
  const result=await db.transaction(async tx=>{
    const bill=data.source==="billing";
    const [item]=bill
      ? await tx.select({filing:billingDoc.filing,party:billingDoc.clientId,kind:billingDoc.kind,file:billingDoc.documentId})
        .from(billingDoc).where(and(eq(billingDoc.id,data.id),isNull(billingDoc.deletedAt))).for("update")
      : await tx.select({filing:document.filing,party:document.clientId,kind:document.category,file:document.id})
        .from(document).where(and(eq(document.id,data.id),isNull(document.deletedAt))).for("update");
    if(!item)return denied;
    if(item.party) {
      const [c]=await tx.select({id:client.id}).from(client)
        .where(and(eq(client.id,item.party),clientVisible(owner),isNull(client.deletedAt)));
      if(!c)return denied;
    }
    if(item.file) {
      const [d]=await tx.select({folderId:document.folderId}).from(document)
        .where(and(eq(document.id,item.file),isNull(document.deletedAt)));
      if(d?.folderId && hidden.includes(d.folderId))return denied;
      if(!bill){
        const [linked]=await tx.select({id:billingDoc.id}).from(billingDoc)
          .where(and(eq(billingDoc.documentId,data.id),isNull(billingDoc.deletedAt))).limit(1);
        if(linked)return {error:"Откройте связанный документ в разделе финансов"};
      }
    }
    const old=item.filing;
    if((old?.revision??0)!==data.revision)return {error:"Запись уже изменилась. Обновите страницу."};
    if(bill && item.kind==="invoice" && (data.op==="pay" || data.fields.cycle!=="none"))
      return {error:"Платежи по выставленному счёту вносятся в разделе финансов"};
    if(data.op==="edit" && bill && data.fields.type!==item.kind)return {error:"Тип выставленного документа изменить нельзя"};
    let filing:Filing;
    try {
      if(data.op==="pay") {
        if(!old)return denied;
        filing=markPaid(old,data.paid,dayKey(new Date()),me.id);
      } else filing=changeFiling(old,data.fields,me.role==="admin");
    } catch(e) {return {error:e instanceof Error ? e.message : "Проверьте данные"};}
    if(bill)await tx.update(billingDoc).set({filing}).where(eq(billingDoc.id,data.id));
    else await tx.update(document).set({filing}).where(eq(document.id,data.id));
    await logActivity({clientId:item.party,refType:bill?"billing_doc":"document",refId:data.id,
      type:bill?"billing_doc":"document",actorId:me.id,
      summary:data.op==="pay"?"В графике отмечена оплата за "+old?.due:"Статус документа — "+STAGES[filing.stage]},tx);
    return {party:item.party};
  });
  if("error" in result)return {error:result.error};
  refresh(result.party);
  return {};
}

export async function addPartyFolder(id:string, name:string):Promise<{error?:string;id?:string}> {
  const me=await requireWriter();
  const parsed=z.object({id:z.uuid(),name:z.string().trim().min(1).max(80)}).safeParse({id,name});
  if(!parsed.success || !await clientInScope(me,id))return {error:"Проверьте контрагента и название папки"};
  const [c]=await db.select({id:client.id}).from(client).where(and(eq(client.id,id),isNull(client.deletedAt)));
  if(!c)return {error:"Контрагент недоступен"};
  const root=await ensureClientFolder(id);
  const hidden=await hiddenFolderIds(me);
  if(!root || hidden.includes(root))return {error:"Нет доступа к папке контрагента"};
  const folderId=await ensureCategory(id,parsed.data.name);
  if(!folderId || hidden.includes(folderId))return {error:"Папка недоступна"};
  refresh(id);
  return {id:folderId};
}
