import { NextResponse } from "next/server";
import { apiUser } from "@/server/api-auth";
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
  try {
    const id = await storeDocument({
      stream: req.body, filename, mime: req.headers.get("content-type"), userId: user.id,
      documentId: uuid("documentId"), folderId: uuid("folderId"), clientId: uuid("clientId"), dealId: uuid("dealId"),
    });
    return NextResponse.json({ id });
  } catch (e) {
    if (e instanceof UploadError) return NextResponse.json({ error: e.message }, { status: 413 });
    console.error(e);
    return NextResponse.json({ error: "Не удалось сохранить файл" }, { status: 500 });
  }
}
