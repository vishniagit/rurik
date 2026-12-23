import { z } from "zod";

export const FILE_TYPES = { invoice:"Счёт", act:"Акт", contract:"Договор", quote:"КП", other:"Иное" } as const;
export const STAGES = {
  inbox:"Входящие", processing:"В работе", review:"На согласовании",
  approved:"Согласован", returned:"На доработке", sent:"Отправлен", signed:"Подписан", closed:"Закрыт",
} as const;
export const CYCLES = { none:"Без оплаты", once:"Разовая", monthly:"Ежемесячная" } as const;
export const filingInput = z.object({
  type:z.enum(["invoice","act","contract","quote","other"]), stage:z.enum(["inbox","processing","review","approved","returned","sent","signed","closed"]), cycle:z.enum(["none","once","monthly"]),
  due:z.union([z.literal(""),z.iso.date().refine(v=>v>="1900-01-01" && v<="9998-12-31")]),
  amount:z.string().trim().regex(/^(?:[0-9]{1,12}(?:[.,][0-9]{1,2})?)?$/).transform(v=>v.replace(",",".")),
  note:z.string().trim().max(500),
}).refine(v=>v.cycle==="none" ? !v.due && !v.amount : (!v.amount || Number(v.amount)>0));

export type FilingInput=z.infer<typeof filingInput>;
export type Filing=FilingInput & {
  revision:number;
  anchor:number;
  receipts:{due:string; paid:string; amount:string; by:string}[];
};

export function nextMonthly(due:string, day:number) {
  const [y,m]=due.split("-").map(Number);
  const end=new Date(Date.UTC(y,m+1,0)).getUTCDate();
  return new Date(Date.UTC(y,m,Math.min(end,day))).toISOString().slice(0,10);
}

export function changeFiling(old:Filing|null, values:FilingInput, admin:boolean):Filing {
  const settled=old?.cycle==="once" && !old.due && old.receipts.length>0;
  if(values.cycle!=="none" && !values.due && !(settled && values.cycle==="once"))
    throw new Error("Укажите дату оплаты");
  if(values.due && old?.receipts.some(p=>p.due===values.due))
    throw new Error("Оплата за этот период уже отмечена");
  if(!admin && (["approved","returned"].includes(values.stage) && values.stage!==old?.stage ||
    old?.stage==="review" && values.stage!=="review")) throw new Error("Решение принимает администратор в основной CRM");
  const anchor=values.cycle==="monthly"
    ? (old?.cycle==="monthly" && old.due===values.due ? old.anchor : Number(values.due.slice(-2))) : 0;
  return {...values,anchor,receipts:old?.receipts??[],revision:(old?.revision??0)+1};
}

export function markPaid(old:Filing, paid:string, today:string, by:string):Filing {
  if(!old.due || old.cycle==="none" || paid>today || paid<"1900-01-01" ||
    old.receipts.some(p=>p.due===old.due)) throw new Error("Проверьте срок и дату оплаты");
  const due=old.cycle==="monthly" ? nextMonthly(old.due,old.anchor) : "";
  if(due>"9999-12-31") throw new Error("Срок выходит за пределы календаря");
  return {...old,due,revision:old.revision+1,receipts:[...old.receipts,{due:old.due,paid,amount:old.amount,by}]};
}
