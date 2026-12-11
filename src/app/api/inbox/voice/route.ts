import { apiUser } from "@/server/api-auth";
import { transcribeVoiceUpload } from "@/server/voice-upload";

export async function POST(req: Request) {
  const me = await apiUser(req);
  if (!me) return Response.json({ error: "Нужен вход" }, { status: 401 });
  if (me.role === "observer") return Response.json({ error: "Роль «Наблюдатель» может только просматривать входящие" }, { status: 403 });
  return transcribeVoiceUpload(req);
}
