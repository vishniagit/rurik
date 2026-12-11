import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { getSetting } from "@/lib/settings/store";
import { cleanHeard } from "@/lib/voice/clean";
import { MAX_VOICE_BYTES } from "@/lib/voice/limits";
import { transcribe, VoiceRecordingError, whisperStatus } from "./telegram/transcribe";

const oversized = "Аудиофайл больше 9 МБ";
const error = (message: string, status: number) => Response.json({ error: message }, { status });
let queue: Promise<unknown> = Promise.resolve();
let activeUploads = 0;

export async function transcribeVoiceUpload(req: Request) {
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !/^(audio|video)\//.test(type) && type !== "application/octet-stream") return error("Это не аудиозапись", 415);
  if (Number(req.headers.get("content-length")) > MAX_VOICE_BYTES) return error(oversized, 413);
  if (!req.body) return error("Пустая запись", 400);
  if (activeUploads >= 3) return error("Распознавание занято. Повторите через минуту", 429);

  activeUploads++;
  let dir: string | undefined;
  try {
    const { whisperModel, whisperDevice } = (await getSetting("telegram")).value;
    const status = whisperStatus(whisperModel, whisperDevice);
    if (!status.binary || !status.model) return error("Распознавание речи не установлено на сервере", 503);

    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_VOICE_BYTES) {
          await reader.cancel().catch(() => undefined);
          return error(oversized, 413);
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    if (!size) return error("Пустая запись", 400);

    dir = await mkdtemp(join(tmpdir(), "ryurik-voice-upload-"));
    const file = join(dir, "audio");
    await writeFile(file, Buffer.concat(chunks, size));
    const run = queue.then(() => transcribe(file, whisperModel, whisperDevice, { uploadedRecording: true }));
    queue = run.catch(() => undefined);
    return Response.json({ text: cleanHeard(await run) }, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof VoiceRecordingError) return error(e.message, 422);
    console.error("[voice upload]", e instanceof Error ? e.name : "unknown error");
    return error("Не удалось распознать запись", 500);
  } finally {
    activeUploads--;
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
