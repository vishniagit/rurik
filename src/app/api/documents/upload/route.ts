import { NextResponse } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { client, deal, folder } from "@/db/schema";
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
  const keys = ["documentId", "folderId", "clientId", "dealId", "consultationId"] as const;
  const target: Record<typeof keys[number], string | null> = { documentId: null, folderId: null, clientId: null, dealId: null, consultationId: null };
  const invalid = () => NextResponse.json({ error: "Проверьте контрагента и папку для загрузки" }, { status: 400 });
  for (const key of keys) {
    const values = url.searchParams.getAll(key);
    if (values.length > 1 || (values[0] && !z.uuid().safeParse(values[0]).success)) return invalid();
    target[key] = values[0]?.toLowerCase() || null;
  }
  if (target.documentId && (target.folderId || target.clientId || target.dealId || target.consultationId)) return invalid();
  // Nothing may be added to a file, client, folder or deal the person cannot see.
  const me = { id: user.id, role: user.role ?? "manager" };
  let folderClient: string | null = null;
  if (target.folderId) {
    const [f] = await db.select({ clientId: folder.clientId }).from(folder).where(eq(folder.id, target.folderId));
    if (!f || (await hiddenFolderIds(me)).includes(target.folderId)) return NextResponse.json({ error: "Нет доступа к этой папке" }, { status: 403 });
    folderClient = f.clientId;
  }
  if (target.consultationId) {
    const c = await getConsultation(target.consultationId, await ownerScope(me));
    if (!c) return NextResponse.json({ error: "Нет доступа к этой консультации" }, { status: 403 });
    if ((target.clientId && target.clientId !== c.c.clientId) || (target.dealId && target.dealId !== c.c.dealId)) return invalid();
    target.clientId = c.c.clientId;
    target.dealId = c.c.dealId;
  }
  if (target.dealId) {
    const [row] = await db.select({ clientId: deal.clientId }).from(deal).where(and(eq(deal.id, target.dealId), isNull(deal.deletedAt)));
    if (!row || !(await dealInScope(me, target.dealId))) return NextResponse.json({ error: "Сделка недоступна" }, { status: 403 });
    if (target.clientId && target.clientId !== row.clientId) return invalid();
    target.clientId = row.clientId;
  }
  if (folderClient && target.clientId && target.clientId !== folderClient) {
    return NextResponse.json({ error: "Выберите папку этого контрагента" }, { status: 400 });
  }
  target.clientId ??= folderClient;
  if (target.clientId) {
    const [row] = await db.select({ id: client.id }).from(client).where(and(eq(client.id, target.clientId), isNull(client.deletedAt)));
    if (!row || !(await clientInScope(me, target.clientId))) return NextResponse.json({ error: "Контрагент недоступен" }, { status: 403 });
  }
  if (target.documentId && !(await documentInScope(me, target.documentId))) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 403 });
  }
  try {
    const id = await storeDocument({ stream: req.body, filename, mime: req.headers.get("content-type"), userId: user.id, uploader: me, ...target });
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof UploadError) return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(e);
    return NextResponse.json({ error: "Не удалось сохранить файл" }, { status: 500 });
  }
}
