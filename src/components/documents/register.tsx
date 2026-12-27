"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ChevronDown, FileText, Folder, FolderPlus, Search, X, CalendarDays, ClipboardCheck } from "lucide-react";
import { toast } from "sonner";
import { CYCLES, FILE_TYPES, STAGES, type FilingInput } from "@/lib/crm/filing";
import { SEGMENTS } from "@/lib/crm/constants";
import { STATUS_LABELS } from "@/lib/billing/calc";
import type { registerData, RegisterRow } from "@/server/documents/register";
import { addPartyFolder, saveFiling } from "@/server/documents/register-actions";
import { updateDocument } from "@/server/documents/actions";
import { UploadButtons } from "./uploader";
import "./register.css";

type Data=Awaited<ReturnType<typeof registerData>>;
type Props={data:Data;role:string;leader?:boolean};
const views={all:"Все",inbox:"Входящие",review:"На согласовании",due:"К оплате",overdue:"Просрочено",paid:"История оплат"};
const date=(v:string)=>v.split("-").reverse().join(".");
const money=(v:string,currency:string|null)=>Number(v).toLocaleString("ru-RU",{maximumFractionDigits:2})+" "+(currency==="RUB"||!currency?"₽":currency);
const options=(labels:Record<string,string>)=>Object.entries(labels).map(([v,label])=><option key={v} value={v}>{label}</option>);

export function Register({data,role,leader=false}:Props) {
  const {rows,filters:f,clients,folders,pageSize,today}=data;
  const writer=role!=="observer";
  const router=useRouter();
  const [busy,start]=useTransition();
  const [adding,setAdding]=useState(false);
  const base=leader?"/m/documents":"/documents/register";
  const client=clients.find(c=>c.id===f.client);
  const selected=folders.find(folder=>folder.id===f.folder);
  const missingTarget=data.invalidTarget || (f.client && !client) || (f.folder && !selected);
  const total=rows[0]?.total??0;
  const url=(patch:Record<string,string|number|undefined>)=>{
    const params=new URLSearchParams();
    for(const [k,v] of Object.entries({...f,file:undefined,page:1,...patch}))
      if(v && !(k==="view" && v==="all") && !(k==="page" && v===1))params.set(k,String(v));
    return base+(params.size?"?"+params:"");
  };
  const nav=(p:Record<string,string|undefined>)=>router.push(url(p),{scroll:false});
  return <div className="rr-register">
    {f.file && <Link className="rr-action" href={base}>← К полному реестру</Link>}
    <div className="rr-line">
      <nav className="rr-tabs" aria-label="Группа контрагентов">
        {Object.entries({all:"Все группы",...SEGMENTS}).map(([k,label])=>
          <Link scroll={false} key={k} aria-current={(f.segment??"all")===k?"page":undefined}
            href={url({segment:k==="all"?undefined:k,client:undefined,folder:undefined})}>{label}</Link>)}
      </nav>
      {writer && !missingTarget && (!f.segment || client) && <UploadButtons target={{clientId:client?.id,folderId:selected?.id}} label="Загрузить"
        onDone={ids=>{if(ids.length)nav({view:"inbox",stage:"",kind:"",q:""});}}/>}
    </div>
    {missingTarget && <p className="rr-hint">Контрагент или папка недоступны. <Link href={base}>Сбросить выбор</Link></p>}
    <div className="rr-filters">
      <label>Контрагент<select value={client?.id??""} onChange={e=>nav({client:e.target.value,folder:undefined})}>
        <option value="">Все контрагенты</option>{clients.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <label>Документ<select value={f.kind} onChange={e=>nav({kind:e.target.value})}><option value="">Все типы</option>{options(FILE_TYPES)}</select></label>
      <label>Статус<select value={f.stage} onChange={e=>nav({stage:e.target.value,view:"all"})}>
        <option value="">Все статусы</option>{options({...STAGES,...STATUS_LABELS})}</select></label>
      <form key={f.q} onSubmit={e=>{e.preventDefault();nav({q:String(new FormData(e.currentTarget).get("q")??"")});}}>
        <label>Поиск<span className="rr-search"><input type="search" defaultValue={f.q} name="q" maxLength={120} placeholder="Файл, номер или ИНН"/>
          <button aria-label="Найти"><Search size={16}/></button></span></label>
      </form>
    </div>
    {client?<div className="rr-folders">
      <Link href={(leader?"/m":"")+"/clients/"+client.id} className="rr-title">{client.name} ↗</Link>
      <div className="rr-line">
        <Link href={url({folder:undefined})} aria-current={!selected?"page":undefined}>Все папки</Link>
        {folders.map(folder=><Link key={folder.id} href={url({folder:folder.id})} aria-current={selected?.id===folder.id?"page":undefined}>
          <Folder size={15}/>{folder.kind==="client"?"Корневая":folder.name}</Link>)}
        {writer && <button className="rr-action" onClick={()=>setAdding(!adding)}><FolderPlus size={16}/>Папка</button>}
      </div>
      {adding && <form className="rr-line" onSubmit={e=>{
        e.preventDefault(); const name=String(new FormData(e.currentTarget).get("name")??"");
        start(async()=>{
          const result=await addPartyFolder(client.id,name);
          if(result.error)toast.error(result.error);
          else { setAdding(false);nav({folder:result.id,view:"all",q:"",kind:"",stage:""}); }
        });
      }}>
        <input aria-label="Название папки" name="name" required maxLength={80} placeholder="Например, Претензии"/>
        <button className="rr-main" disabled={busy}>Создать</button>
      </form>}
    </div>:<p className="rr-hint">Выберите контрагента, чтобы открыть его папки и загрузить файлы. Новые файлы попадут во «Входящие» до первого разбора.</p>}
    <nav className="rr-views" aria-label="Разделы реестра">
      {Object.entries(views).map(([k,v])=><Link key={k} href={url({view:k,stage:""})} scroll={false}
        aria-current={k===f.view?"page":undefined}>{v}{k===f.view && <b>{total}</b>}</Link>)}
    </nav>
    {rows.length===0 ? <div className="rr-empty"><Folder size={30}/><strong>Здесь пока нет документов</strong>
      <Link className="rr-action" href={base}>Показать весь реестр</Link></div> :
      <div className="rr-list">{rows.map(row=><Entry key={row.source+row.id+":"+row.filing?.revision+":"+row.folder+":"+f.view}
        row={row} role={role} data={data} leader={leader} overdue={!!row.due && row.due<today}/>)}</div>}
    {(f.page>1 || total>pageSize) && <div className="rr-line">
      {f.page>1 && <Link href={url({page:f.page-1})}>← Назад</Link>}<span>Страница {f.page}</span>
      {total>f.page*pageSize && <Link href={url({page:f.page+1})}>Далее →</Link>}
    </div>}
  </div>;
}

function Entry({row:r,data,role,leader,overdue}:Props & {row:RegisterRow;overdue:boolean}) {
  const router=useRouter();
  const [open,setOpen]=useState(!!data.filters.file);
  const [busy,start]=useTransition();
  const [cycle,setCycle]=useState<FilingInput["cycle"]>(r.filing?.cycle??"none");
  const [stage,setStage]=useState(r.stage);
  const [error,setError]=useState("");
  const invoice=r.source==="billing" && r.kind==="invoice";
  const settled=r.filing?.cycle==="once" && !r.due && !!r.paid;
  const target={source:r.source,id:r.id,revision:r.filing?.revision??0};
  const link=(r.source==="billing"?"/billing/":"/documents/")+r.id;
  const last=r.filing?.receipts??[];
  const save=(value:object)=>{
    setError("");
    start(async()=>{
      try {
        const res=await saveFiling({...target,...value});
        if(res.error){setError(res.error);return;}
        toast.success("Сохранено");setOpen(false);router.refresh();
      } catch {setError("Не удалось сохранить. Обновите страницу и проверьте запись.");}
    });
  };
  const allowed=Object.entries(STAGES).filter(([k])=>role==="admin" || k===r.stage ||
      (r.stage!=="review" && k!=="approved" && k!=="returned"));
  return <article className="rr-entry">
    <div className="rr-row">
      <div className="rr-ident">
        <FileText size={20} aria-hidden/>
        <div>
          <Link className="rr-title" href={link}>{FILE_TYPES[r.kind]} · {r.title}</Link>
          <p>{r.name??"Без контрагента"}{r.segment && " · "+SEGMENTS[r.segment]}{r.folder_name && " / "+r.folder_name}</p>
          <p>{date(r.dated)}{r.source==="billing" && " · Финансы"}</p>
        </div>
      </div>
      <div className="rr-states">
        <span data-stage={r.stage}>{STAGES[r.stage]}</span>
        {r.bill_status && <span data-stage={r.bill_status}>{STATUS_LABELS[r.bill_status]}</span>}
      </div>
      <div className="rr-money">
        {r.amount && <strong>{invoice && (r.bill_status==="sent" || r.bill_status==="partial")?"Остаток ":""}{money(r.amount,r.currency)}</strong>}
        {r.due && <span data-late={overdue}><CalendarDays size={13}/>{overdue?"Просрочено с ":"До "}{date(r.due)}</span>}
        {r.paid && <span>{settled?"Оплачено":"Оплата"} {date(r.paid)}</span>}
        {invoice ? <small>Разовая</small> : r.filing && r.filing.cycle!=="none" && <small>{CYCLES[r.filing.cycle]}</small>}
      </div>
      <button type="button" className="rr-action" aria-expanded={open} onClick={()=>{setOpen(!open); setCycle(r.filing?.cycle??"none");setStage(r.stage);setError("");}}>
        {open?<X size={15}/>:<ChevronDown size={15}/>}{open?"Свернуть":role==="observer"?"Подробнее":r.stage==="review"&&role==="admin"?"Решение":"Разобрать"}
      </button>
    </div>
    {open && <div className="rr-edit">
      <div className="rr-line">
        <Link className="rr-action" href={link}>{r.source==="billing"?"Открыть в финансах":"Открыть файл"} ↗</Link>
        {r.file_id && r.source==="billing" && <Link className="rr-action" href={"/documents/"+r.file_id}>Файл ↗</Link>}
        {r.party && <Link className="rr-action" href={(leader?"/m/documents":"/documents/register")+"?client="+r.party}>Все папки контрагента →</Link>}
      </div>
      {r.filing?.note && <p className="rr-note">{r.filing.note}</p>}
      {role!=="observer" && <>
        {r.source==="file" && (!r.party || (!!data.filters.client && data.folders.length>0)) && <form className="rr-line" onSubmit={e=>{
          e.preventDefault();
          const value=String(new FormData(e.currentTarget).get("destination")??"");
          start(async()=>{
            const res=await updateDocument(r.id,r.party?{folderId:value}:{clientId:value});
            if(!res.ok)setError(res.error??"Не удалось переместить");
            else {toast.success("Файл перемещён");router.refresh();setOpen(false);}
          });
        }}>
          <select aria-label={r.party?"Папка назначения":"Привязать контрагента"} name="destination" required defaultValue="">
            <option value="">{r.party?"Выберите папку":"Выберите контрагента"}</option>
            {(r.party?data.folders:data.clients).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button disabled={busy} className="rr-action">{r.party?"Переместить":"Привязать"}</button>
        </form>}
        <form className="rr-fields" onSubmit={e=>{
          e.preventDefault(); const fields=Object.fromEntries(new FormData(e.currentTarget));
          save({op:"edit",fields:{type:r.kind,due:"",amount:"",...fields}});
        }}>
          {r.source==="file" && <label>Вид документа<select name="type" defaultValue={r.kind}>{options(FILE_TYPES)}</select></label>}
          <label>Согласование<select name="stage" value={stage} onChange={e=>setStage(e.target.value as typeof stage)}>
            {allowed.map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></label>
          {invoice?<p className="rr-hint">Срок и поступления по счёту меняются в финансах.</p>:
            <label>Оплата<select name="cycle" value={cycle} onChange={e=>setCycle(e.target.value as typeof cycle)}>{options(CYCLES)}</select></label>}
          {invoice && <input type="hidden" name="cycle" value="none"/>}
          {!invoice && cycle!=="none" && <>
            <label>Срок оплаты<input name="due" type="date" defaultValue={r.due??""} required={!(settled && cycle==="once")}/></label>
            <label>Сумма, {r.currency??"₽"}<input name="amount" inputMode="decimal" defaultValue={r.filing?.amount??""} placeholder="Необязательно"/></label>
          </>}
          <label className="rr-wide">Комментарий<textarea name="note" maxLength={500} defaultValue={r.filing?.note??""} placeholder="Что нужно проверить или исправить?"/></label>
          <div className="rr-line rr-wide">
            {r.stage!=="review" && <button type="button" className="rr-action" onClick={()=>setStage("review")}><ClipboardCheck size={16}/>На согласование</button>}
            {r.stage==="review" && role==="admin" && <>
              <button type="button" className="rr-action" onClick={()=>setStage("approved")}>Согласовать</button>
              <button type="button" className="rr-action" onClick={()=>setStage("returned")}>На доработку</button>
            </>}
            <button disabled={busy} className="rr-main">{busy?"Сохраняю…":stage!==r.stage?"Сохранить · "+STAGES[stage]:"Сохранить"}</button>
          </div>
        </form>
        {!invoice && r.due && <form className="rr-line" onSubmit={e=>{
          e.preventDefault();save({op:"pay",paid:new FormData(e.currentTarget).get("paid")});
        }}>
          <label>Фактическая дата<input type="date" name="paid" required max={data.today} defaultValue={data.today}/></label>
          <button disabled={busy} className="rr-main">Отметить оплату за {date(r.due)}</button>
          <p className="rr-hint rr-wide">Отметка в графике не создаёт банковскую операцию.{r.filing?.cycle==="monthly" && " Срок перейдёт на следующий месяц."}</p>
        </form>}
      </>}
      {!!last.length && <div className="rr-history"><strong>История оплат</strong>{last.slice().reverse().map(p=>
        <p key={p.due}>Срок {date(p.due)} · оплачено {date(p.paid)}{p.amount && " · "+money(p.amount,r.currency)}</p>)}</div>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>}
  </article>;
}
