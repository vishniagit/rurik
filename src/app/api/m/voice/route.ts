import { apiUser } from "@/server/api-auth";
import { transcribeVoiceUpload } from "@/server/voice-upload";

export async function POST(req: Request) {
  const me = await apiUser(req);
  if (!me) return Response.json({ error: "Нужен вход" }, { status: 401 });
  if (me.role !== "admin") return Response.json({ error: "Только для руководителя" }, { status: 403 });
  return transcribeVoiceUpload(req);
}
