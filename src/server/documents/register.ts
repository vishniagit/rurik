import "server-only";
import { and, asc, eq, isNull, notInArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client, folder } from "@/db/schema";
import { ownerScope, clientVisible } from "@/server/scope";
import { hiddenFolderIds } from "./folders";
import { parseSegment, type Segment } from "@/lib/crm/constants";
import type { Filing, FilingInput } from "@/lib/crm/filing";
import type { BillingStatus } from "@/db/schema/billing";
import { dayKey } from "@/app/m/dates";

export type RegisterRow = {
  id:string; source:"file"|"billing"; title:string; party:string|null; name:string|null; segment:Segment|null;
  folder:string|null; folder_name:string|null; file_id:string|null; filing:Filing|null; kind:FilingInput["type"];
  stage:FilingInput["stage"]; bill_status:BillingStatus|null; amount:string|null; currency:string|null;
  due:string|null; paid:string|null; dated:string; total:number;
};
export const PAGE=40;
export type Search=Record<string,string|string[]|undefined>;
export function registerFilters(sp:Search) {
  const val=(v:unknown)=>typeof v==="string"?v.trim().slice(0,120):"";
  const uuid=(v:unknown)=>z.uuid().safeParse(v).data?.toLowerCase();
  const view=val(sp.view);
  return {segment:parseSegment(sp.segment),client:uuid(sp.client),folder:uuid(sp.folder),file:uuid(sp.file),
    view:["inbox","review","due","overdue","paid"].includes(view)?view:"all",
    q:val(sp.q),kind:val(sp.kind),stage:val(sp.stage),page:Math.max(1,Math.min(100000,parseInt(val(sp.page),10)||1))};
}

export function registerQuery(f:ReturnType<typeof registerFilters>, owner:string|null, hidden:string[], today:string) {
  const visible = hidden.length ? sql`and (d.folder_id is null or d.folder_id not in (${sql.join(hidden.map(id=>sql`${id}::uuid`),sql`, `)}))` : sql``;
  const term="%"+f.q.replace(/[\\%_]/g,c=>"\\"+c)+"%";
  return sql`
    with entries as (
      select d.id, 'file' as source, d.title, d.client_id as party, d.folder_id as folder, d.id as file_id,
        d.filing, coalesce(d.filing->>'type', case when d.contract is not null then 'contract' else 'other' end) as kind,
        coalesce(d.filing->>'stage','inbox') as stage, null::text as bill_status, nullif(d.filing->>'amount','') as amount,
        'RUB' as currency, nullif(d.filing->>'due','') as due, d.filing->'receipts'->-1->>'paid' as paid,
        (d.created_at at time zone 'Europe/Moscow')::date::text as dated
      from document d where d.deleted_at is null ${visible}
        and not exists(select 1 from billing_doc b where b.document_id=d.id and b.deleted_at is null and b.client_id=d.client_id)
      union all
      select b.id, 'billing', '№ '||b.number, b.client_id, d.folder_id, d.id, b.filing, b.kind,
        coalesce(b.filing->>'stage','processing'), b.status,
        case when b.kind='invoice' and b.status in ('partial','sent') then (b.total-b.paid_total)::text else coalesce(nullif(b.filing->>'amount',''),b.total::text) end,
        b.currency, case when b.kind='invoice' then case when b.status in ('sent','partial') then b.due_date::text end
          else nullif(b.filing->>'due','') end,
        case when b.kind='invoice' then coalesce((select max(p.date)::text from payment p where p.invoice_id=b.id),(b.paid_at at time zone 'Europe/Moscow')::date::text)
          else b.filing->'receipts'->-1->>'paid' end, b.date::text
      from billing_doc b left join document d on d.id=b.document_id and d.deleted_at is null and d.client_id=b.client_id
      where b.deleted_at is null ${visible}
    )
    select e.*, c.name, c.segment, f.name as folder_name, count(*) over()::int as total
    from entries e left join client c on c.id=e.party left join folder f on f.id=e.folder
    where c.deleted_at is null
      ${owner ? sql`and (e.party is null or c.owner_id=${owner})` : sql``}
      ${f.client ? sql`and e.party=${f.client}::uuid` : sql``}
      ${f.segment ? sql`and c.segment=${f.segment}` : sql``}
      ${f.folder ? sql`and e.folder=${f.folder}::uuid` : sql``}
      ${f.file ? sql`and e.file_id=${f.file}::uuid` : sql``}
      ${f.q ? sql`and (e.title ilike ${term} or c.name ilike ${term} or c.inn ilike ${term})` : sql``}
      ${f.kind ? sql`and e.kind=${f.kind}` : sql``}
      ${f.stage ? sql`and (e.stage=${f.stage} or e.bill_status=${f.stage})` : sql``}
      ${f.view==="inbox" || f.view==="review" ? sql`and e.stage=${f.view}` : sql``}
      ${f.view==="due" ? sql`and e.due is not null` : sql``}
      ${f.view==="overdue" ? sql`and e.due < ${today}` : sql``}
      ${f.view==="paid" ? sql`and (e.paid is not null or e.bill_status='paid')` : sql``}
    order by ${["due","overdue"].includes(f.view)?sql`e.due asc,`:sql``} e.dated desc,e.id
    limit ${PAGE} offset ${(f.page-1)*PAGE}`;
}

export async function registerData(me:{id:string;role:string},sp:Search) {
  const filters=registerFilters(sp);
  const invalidTarget=Boolean((sp.client && !filters.client) || (sp.folder && !filters.folder));
  const today=dayKey(new Date());
  const [owner,hidden]=await Promise.all([ownerScope(me),hiddenFolderIds(me)]);
  const [rows,clients,folders]=await Promise.all([
    db.execute<RegisterRow>(registerQuery(filters,owner,hidden,today)),
    db.select({id:client.id,name:client.name,segment:client.segment}).from(client)
      .where(and(isNull(client.deletedAt),clientVisible(owner),filters.segment?eq(client.segment,filters.segment):undefined))
      .orderBy(asc(client.name)),
    filters.client?db.select({id:folder.id,name:folder.name,kind:folder.kind}).from(folder)
      .innerJoin(client,eq(client.id,folder.clientId))
      .where(and(eq(folder.clientId,filters.client),isNull(client.deletedAt),clientVisible(owner),
        hidden.length?notInArray(folder.id,hidden):undefined)).orderBy(asc(folder.name)):[],
  ]);
  return {rows:Array.from<RegisterRow>(rows),clients,folders,filters,today,pageSize:PAGE,invalidTarget};
}
