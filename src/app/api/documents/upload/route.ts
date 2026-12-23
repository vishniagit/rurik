import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { folder } from "@/db/schema";
import { apiUser } from "@/server/api-auth";
import { getConsultation } from "@/server/consulting/service";
import { hiddenFolderIds } from "@/server/documents/folders";
import { clientInScope, dealInScope, documentInScope, ownerScope } from "@/server/scope";
import { maxUploadBytes, storeDocument, UploadError } from "@/server/documents/service";

/**
 * Raw-body upload: POST /api/documents/upload?filename=…&folderId=&clientId=&dealId=&documentId=
 * Body is the file itself (streamed to disk). Content-Type = file type.
 */
export async function POST(req: Request) {
  const user = await apiUser(req);
  if (!user) return NextResponse.json({ error: "Нужен вход" }, { status: 401 });
  if (user.role === "observer") return NextResponse.json({ error: "Наблюдатель не может загружать файлы" }, { status: 403 });
  const url = new URL(req.url);
  const filename = url.searchParams.get("filename");
  if (!filename || !req.body) return NextResponse.json({ error: "Нет файла" }, { status: 400 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len && len > (await maxUploadBytes())) return NextResponse.json({ error: "Файл больше разрешённого размера (Настройки → Документы)" }, { status: 413 });
  const uuid = (k: string) => {
    const v = url.searchParams.get(k);
    return v && /^[0-9a-f-]{36}$/.test(v) ? v : null;
  };
  // Nothing may be added to a file, client, folder or deal the person cannot see.
  const me = { id: user.id, role: user.role ?? "manager" };
  const target = { documentId: uuid("documentId"), folderId: uuid("folderId"), clientId: uuid("clientId"), dealId: uuid("dealId"), consultationId: uuid("consultationId") };
  let folderClient: string | null = null;
  if (target.folderId) {
    const [f] = await db.select({ clientId: folder.clientId }).from(folder).where(eq(folder.id, target.folderId));
    if (!f || (await hiddenFolderIds(me)).includes(target.folderId)) return NextResponse.json({ error: "Нет доступа к этой папке" }, { status: 403 });
    folderClient = f.clientId;
  }
  if (target.consultationId) {
    const c = await getConsultation(target.consultationId, await ownerScope(me));
    if (!c) return NextResponse.json({ error: "Нет доступа к этой консультации" }, { status: 403 });
    target.clientId = c.c.clientId;
    target.dealId = c.c.dealId;
  }
  if (folderClient && target.clientId && target.clientId !== folderClient) {
    return NextResponse.json({ error: "Выберите папку этого контрагента" }, { status: 400 });
  }
  target.clientId ??= folderClient;
  if ((target.documentId && !(await documentInScope(me, target.documentId))) || !(await clientInScope(me, target.clientId)) || !(await dealInScope(me, target.dealId))) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }
  try {
    const id = await storeDocument({ stream: req.body, filename, mime: req.headers.get("content-type"), userId: user.id, ...target });
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof UploadError) return NextResponse.json({ error: e.message }, { status: 413 });
    console.error(e);
    return NextResponse.json({ error: "Не удалось сохранить файл" }, { status: 500 });
  }
}
