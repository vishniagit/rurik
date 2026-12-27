import { describe, expect, it } from "vitest";
import { changeFiling, filingForNewVersion, filingInput, markPaid, type FilingInput } from "@/lib/crm/filing";
import { parseSegment } from "@/lib/crm/constants";
import { clientFormSchema, transferSchema } from "@/lib/validation/crm";

const input:FilingInput={type:"contract",stage:"review",cycle:"monthly",due:"2028-01-31",amount:"12000.50",note:""};
describe("Реестр документов",()=>{
  it("разрешает брать в работу только холодные лиды с указанной группой",()=>{
    const row={id:"3a80fec4-6953-435f-8fd5-dce12796a756",segment:"unassigned",status:"cold"};
    const transfer={rows:[row],destination:"internal",activate:true};
    expect(transferSchema.safeParse(transfer).success).toBe(true);
    expect(transferSchema.safeParse({...transfer,destination:"unassigned"}).success).toBe(false);
    const rows=[row,{...row,id:"072de373-90dc-42a4-85f4-4d83236abf8d",status:"active"}];
    expect(transferSchema.safeParse({...transfer,rows}).success).toBe(false);
    expect(transferSchema.safeParse({...transfer,rows,activate:false,destination:"external"}).success).toBe(true);
    expect(transferSchema.safeParse({...transfer,rows:[row,{...row,id:row.id.toUpperCase()}]}).success).toBe(false);
    expect(transferSchema.safeParse({...transfer,rows:[]}).success).toBe(false);
  });
  it("сохраняет день графика после короткого месяца",()=>{
    const r=changeFiling(null,input,false);
    const feb=markPaid(r,"2028-01-29","2028-01-29","1");
    expect(feb.due).toBe("2028-02-29");
    const approved=changeFiling(feb,{...input,due:feb.due,stage:"approved"},true);
    const mar=markPaid(approved,"2028-03-02","2028-03-02","1");
    expect(mar.due).toBe("2028-03-31");
    expect(mar.receipts).toHaveLength(2);
    expect(mar.receipts[1].paid).toBe("2028-03-02");
  });
  it("не даёт менеджеру согласовать документ или снять его с рассмотрения",()=>{
    const r=changeFiling(null,input,false);
    expect(()=>changeFiling(r,{...input,stage:"approved"},false)).toThrow();
    expect(()=>changeFiling(r,{...input,stage:"closed"},false)).toThrow();
    expect(changeFiling(r,{...input,stage:"returned"},true).revision).toBe(2);
  });
  it("после корректировки графика пропускает уже оплаченные месяцы и сохраняет последний день",()=>{
    const paid=(row:ReturnType<typeof changeFiling>)=>markPaid(row,"2028-04-30","2028-04-30","1");
    const first=changeFiling(null,{...input,due:"2028-03-31"},false);
    const old=paid(paid(first));
    const edited=changeFiling(old,input,false);
    const next=paid(paid(edited));
    expect(next.due).toBe("2028-05-31");
    expect(next.receipts.map(p=>p.due)).toEqual(["2028-03-31","2028-04-30","2028-01-31","2028-02-29"]);
    expect(()=>paid(changeFiling(null,{...input,due:"9998-12-31"},false))).toThrow("календаря");
  });
  it("при замене файла обновляет ревизию и отправляет новую версию на проверку без потери оплат",()=>{
    const original=changeFiling(null,{...input,stage:"approved",note:"Условия"},true);
    const paid=markPaid(original,"2028-02-01","2028-02-01","1");
    const next=filingForNewVersion(paid,"other","inbox");
    expect(next).toEqual({...paid,stage:"review",revision:paid.revision+1});
    expect(filingForNewVersion(next,"other","inbox").revision).toBe(next.revision+1);
    expect(filingForNewVersion(null,"invoice","processing")).toMatchObject({type:"invoice",stage:"processing",revision:1});
    expect(filingForNewVersion(null,"other","inbox")).toMatchObject({type:"other",stage:"inbox",revision:1});
  });
  it("разрешает менеджеру дописать комментарий, но требует пересогласовать новые условия",()=>{
    const fields={...input,stage:"approved"} as const;
    const approved=changeFiling(null,fields,true);
    expect(changeFiling(approved,{...fields,note:"Звонок"},false).stage).toBe("approved");
    expect(()=>changeFiling(approved,{...fields,amount:"2000"},false)).toThrow("повторно");
    expect(()=>changeFiling(approved,{...fields,due:"2028-01-30"},false)).toThrow("повторно");
    expect(changeFiling(approved,{...fields,stage:"review",amount:"2000"},false).stage).toBe("review");
  });
  it("закрывает разовую оплату и отсекает дубликаты и будущие оплаты",()=>{
    const once=changeFiling(null,{...input,cycle:"once"},true);
    const paid=markPaid(once,"2028-01-29","2028-01-29","1");
    expect(paid.due).toBe("");
    expect(()=>markPaid(paid,"2028-01-29","2028-01-29","1")).toThrow();
    expect(()=>markPaid(once,"2028-02-01","2028-01-29","1")).toThrow();
    expect(()=>changeFiling(paid,input,true)).toThrow();
  });
  it("проверяет даты и суммы, принимает запятую",()=>{
    expect(filingInput.parse({...input,amount:"35,45"}).amount).toBe("35.45");
    expect(filingInput.safeParse({...input,due:"2027-02-29"}).success).toBe(false);
    expect(filingInput.safeParse({...input,amount:"-1"}).success).toBe(false);
    expect(()=>changeFiling(null,{...input,due:""},true)).toThrow();
  });
  it("различает группы, сохраняет прежний формат карточки, принимает холодные лиды",()=>{
    expect(parseSegment("unknown")).toBeUndefined();
    const card={kind:"company",name:"Тест",status:"active"};
    expect(clientFormSchema.safeParse(card).success).toBe(true);
    for(const segment of ["internal","external","unassigned"])
      expect(clientFormSchema.safeParse({...card,segment,status:"cold"}).success).toBe(true);
    expect(clientFormSchema.safeParse({...card,segment:"invalid"}).success).toBe(false);
  });
});
