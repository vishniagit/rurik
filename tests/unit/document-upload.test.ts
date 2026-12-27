import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/documents/upload/route";
import { billingDoc, document, documentVersion } from "@/db/schema";
import { changeFiling } from "@/lib/crm/filing";

// Keep the route and persistence code real. No network, disk, database or worker.
const io = vi.hoisted(() => ({
  user: vi.fn(), rows: vi.fn(), consultation: vi.fn(), hidden: vi.fn(), save: vi.fn(),
  enqueue: vi.fn(), remove: vi.fn(), lock: vi.fn(), inserted: vi.fn(), changed: vi.fn(),
}));
vi.mock("@/server/api-auth", () => ({ apiUser: io.user }));
vi.mock("@/lib/settings/store", () => ({ getSetting: () => ({ value: { maxUploadMb: 1 } }) }));
vi.mock("@/lib/queue", () => ({ enqueue: io.enqueue }));
vi.mock("@/server/activity", () => ({ logActivity: vi.fn() }));
vi.mock("@/server/consulting/service", () => ({ getConsultation: io.consultation }));
vi.mock("@/server/scope", () => ({
  clientInScope: () => true, dealInScope: () => true, documentInScope: () => true, ownerScope: () => null,
}));
vi.mock("@/server/documents/folders", () => ({
  hiddenFolderIds: io.hidden, categoryFor: () => "Договоры", ensureCategory: () => "contracts", timelineTitle: () => "Файл",
}));
vi.mock("@/server/documents/quota", () => ({ quotaProblem: () => null }));
vi.mock("@/server/documents/storage", () => ({
  saveStream: io.save, storagePath: (key:string) => key, guessMime: () => "application/pdf", sanitizeFilename: (name:string) => name,
}));
vi.mock("node:fs/promises", () => ({ rm: io.remove }));
vi.mock("@/db", () => {
  const tx = {
    select: () => ({ from: (table: unknown) => ({ where: () => {
      const rows = io.rows(table);
      return Object.assign(rows, { for: (mode:string) => { io.lock(table,mode); return rows; } });
    } }) }),
    insert: (table: unknown) => ({ values: (fields:unknown) => {
      io.inserted(table, fields);
      return { returning: () => [{ id:"new" }] };
    } }),
    update: (table: unknown) => ({ set: (fields:unknown) => ({ where: () => io.changed(table, fields) }) }),
  };
  return { db: { ...tx, transaction: (run:(t:typeof tx)=>unknown) => run(tx) } };
});

const party="3a80fec4-6953-435f-8fd5-dce12796a756";
const second="072de373-90dc-42a4-85f4-4d83236abf8d";
const upload = (query:string) => POST(new Request("http://localhost/api/documents/upload?filename=act.pdf&"+query, {
  method:"POST",body:"pdf",
}));

describe("Загрузка в реестр",()=>{
  beforeEach(()=>{
    vi.resetAllMocks();
    io.user.mockReturnValue({ id:"manager",role:"manager" });
    io.rows.mockImplementation(()=>[]);
    io.hidden.mockReturnValue([]);
    io.save.mockResolvedValue({ key:"new-file",size:3,sha256:"hash" });
    io.enqueue.mockResolvedValue(undefined);
    io.remove.mockResolvedValue(undefined);
  });
  it.each(["clientId=no","folderId="+party+"&folderId="+second,"documentId="+party+"&clientId="+second,
    "dealId=------------------------------------","consultationId=1"])("отклоняет неоднозначный адрес %s",async query=>{
    expect((await upload(query)).status).toBe(400);
    expect(io.save).not.toHaveBeenCalled();
  });
  it("сохраняет привязку при заглавных буквах в идентификаторе",async()=>{
    io.rows.mockReturnValueOnce([{clientId:party}]).mockReturnValueOnce([{id:party}]);
    expect((await upload("folderId="+second.toUpperCase())).status).toBe(200);
    expect(io.inserted).toHaveBeenCalledWith(document,expect.objectContaining({folderId:second,clientId:party}));
  });
  it("не смешивает папку, сделку и консультацию разных контрагентов",async()=>{
    io.rows.mockReturnValueOnce([{clientId:party}]).mockReturnValueOnce([{clientId:second}]);
    expect((await upload("folderId="+party+"&dealId="+second)).status).toBe(400);
    io.consultation.mockReturnValue({c:{clientId:party,dealId:null}});
    expect((await upload("consultationId="+party+"&clientId="+second)).status).toBe(400);
    expect(io.save).not.toHaveBeenCalled();
  });
  it("проверяет доступ к автоматически выбранной папке и убирает несохранённый файл",async()=>{
    io.rows.mockReturnValueOnce([{id:party}]);
    io.hidden.mockReturnValue(["contracts"]);
    expect((await upload("clientId="+party)).status).toBe(403);
    expect(io.inserted).not.toHaveBeenCalled();
    expect(io.remove).toHaveBeenCalledWith("new-file",{force:true});
  });
  it("не загружает файлы наблюдателя и не создаёт версию удалённого документа",async()=>{
    io.user.mockReturnValueOnce({id:"reader",role:"observer"});
    expect((await upload("")).status).toBe(403);
    expect(io.save).not.toHaveBeenCalled();
    expect((await upload("documentId="+party)).status).toBe(404);
    expect(io.remove).toHaveBeenCalledOnce();
    expect(io.inserted).not.toHaveBeenCalled();
    expect(io.enqueue).not.toHaveBeenCalled();
  });
  it("блокирует документ на время записи, очищает старый текст и обновляет связанный счёт",async()=>{
    const filing=changeFiling(null,{type:"invoice",stage:"approved",amount:"",due:"",cycle:"none",note:"Условия"},true);
    io.rows.mockReturnValueOnce([{filing:null,contract:null,folderId:null}]).mockReturnValueOnce([{v:2}])
      .mockReturnValueOnce([{id:second,kind:"invoice",filing}]);
    expect((await upload("documentId="+party)).status).toBe(200);
    expect(io.lock).toHaveBeenCalledWith(document,"update");
    expect(io.lock).toHaveBeenCalledWith(billingDoc,"update");
    expect(io.inserted).toHaveBeenCalledWith(documentVersion,expect.objectContaining({version:3,documentId:party}));
    expect(io.changed).toHaveBeenCalledWith(document,expect.objectContaining({textContent:null,pages:null,summary:null,version:3}));
    expect(io.changed).toHaveBeenCalledWith(billingDoc,{filing:{...filing,revision:2,stage:"review"}});
    expect(io.remove).not.toHaveBeenCalled();
    expect(io.enqueue).toHaveBeenCalledOnce();
  });
});
