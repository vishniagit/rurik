import { createWriteStream } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { MAX_MEETING_BYTES, MAX_MEETING_TEXT } from "@/lib/director/transcript";
import { getSetting } from "@/lib/settings/store";
import { transcribe, VoiceRecordingError, whisperStatus } from "@/server/telegram/transcribe";

const mime = /^audio\/(?:mpeg|mp3|mp4|m4a|x-m4a|ogg|wav|x-wav|webm|flac|x-flac)$/;
const headers = { "cache-control": "private, no-store" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });
const oversized = () => error("Запись больше 64 МБ. Разделите её на части.", 413);
let busy = false;

/** Called only after checking the director's session, role and origin.
 * The text is returned for review. Nothing enters project memory or the task parser here. */
export async function transcribeMeeting(req: Request): Promise<Response> {
  const type = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!mime.test(type)) return error("Выберите аудиозапись MP3, M4A, OGG, WAV, FLAC или WebM.", 415);
  const length = req.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length)) return error("Неверный размер записи.", 400);
  if (Number(length) > MAX_MEETING_BYTES) return oversized();
  if (!req.body || length === "0") return error("Запись пустая.", 400);
  if (busy) return error("Сейчас расшифровывается другая запись. Повторите позже.", 429);

  // Only one meeting per process. Short dictation and Telegram have independent limits.
  busy = true;
  const signal = AbortSignal.any([req.signal, AbortSignal.timeout(30 * 60_000)]);
  const upload = AbortSignal.any([signal, AbortSignal.timeout(4 * 60_000)]);
  let dir: string | undefined;
  let size = 0;
  let uploaded = false;
  try {
    upload.throwIfAborted();
    const { whisperModel, whisperDevice } = (await getSetting("telegram")).value;
    const st = whisperStatus(whisperModel, whisperDevice);
    if (!st.binary || !st.model || !st.ffmpeg) {
      return error("Распознавание на сервере недоступно. Проверьте Whisper, модель и FFmpeg.", 503);
    }

    dir = await mkdtemp(join(tmpdir(), "ryurik-meeting-"));
    const path = join(dir, "recording");
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        if (size > MAX_MEETING_BYTES) return done(new Error("TOO_LARGE"));
        done(null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(req.body as import("node:stream/web").ReadableStream),
      limit,
      createWriteStream(path, { mode: 0o600, flags: "wx" }),
      { signal: upload },
    );
    uploaded = true;
    if (!size) return error("Запись пустая.", 400);
    if (length !== null && Number(length) !== size) return error("Запись передана не полностью. Повторите загрузку.", 400);
    signal.throwIfAborted();
    const text = await transcribe(path, whisperModel, whisperDevice, { uploadedRecording: true, meeting: true, signal });
    signal.throwIfAborted();
    if (!text) return error("Речь не распознана. Проверьте звук в записи.", 422);
    if (text.length > MAX_MEETING_TEXT) return error("Текст превышает 80 000 символов. Разделите запись на части.", 422);
    return Response.json({ text }, { headers });
  } catch (e) {
    if (req.signal.aborted) return error("Расшифровка отменена.", 499);
    if (size > MAX_MEETING_BYTES) return oversized();
    if (!uploaded && upload.aborted) return error("Истекло время загрузки. Повторите загрузку записи.", 408);
    if (signal.aborted) return error("Истекло время расшифровки. Разделите запись на части.", 504);
    if (e instanceof VoiceRecordingError) return error(e.message, 422);
    return error("Не удалось расшифровать запись. Повторите попытку.", 500);
  } finally {
    try {
      if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 3 });
    } finally {
      busy = false;
    }
  }
}
