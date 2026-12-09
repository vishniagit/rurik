import { NextResponse } from "next/server";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getSetting } from "@/lib/settings/store";
import { cleanHeard } from "@/lib/voice/clean";
import { apiUser } from "@/server/api-auth";
import { transcribe } from "@/server/telegram/transcribe";

export const dynamic = "force-dynamic";

/** A voice note is a minute or two; the proxy in front buffers at most 10 MB of a body. */
const MAX_BYTES = 9 * 1024 * 1024;
/** One recognition at a time: whisper takes all the cores it is given. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * POST /api/m/voice — body: the recording itself (any type ffmpeg reads: webm, ogg, m4a, 3gp, wav).
 * Speech → text on this server (local whisper, nothing leaves the office). The leader app puts the text into the form.
 */
export async function POST(req: Request) {
  const me = await apiUser(req);
  if (!me) return NextResponse.json({ error: "Нужен вход" }, { status: 401 });
  if (me.role !== "admin") return NextResponse.json({ error: "Только для руководителя" }, { status: 403 });
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !/^(audio|video)\//.test(type) && type !== "application/octet-stream") return NextResponse.json({ error: "Это не аудиозапись" }, { status: 415 });
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BYTES) return NextResponse.json({ error: "Запись слишком длинная — до двух-трёх минут" }, { status: 413 });
  const body = Buffer.from(await req.arrayBuffer());
  if (!body.length) return NextResponse.json({ error: "Пустая запись" }, { status: 400 });
  if (body.length > MAX_BYTES) return NextResponse.json({ error: "Запись слишком длинная — до двух-трёх минут" }, { status: 413 });

  const tmp = await mkdtemp(join(tmpdir(), "ryurik-m-voice-"));
  try {
    const file = join(tmp, "voice");
    await writeFile(file, body);
    const tg = (await getSetting("telegram")).value;
    const run = queue.then(() => transcribe(file, tg.whisperModel, tg.whisperDevice));
    queue = run.catch(() => undefined);
    return NextResponse.json({ text: cleanHeard(await run) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error("[m/voice]", e);
    const msg = (e as Error).message;
    return NextResponse.json({ error: msg.includes("не установлено") ? msg : "Не удалось распознать запись" }, { status: 500 });
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
