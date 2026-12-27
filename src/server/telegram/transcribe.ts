import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { MAX_VOICE_SECONDS } from "@/lib/voice/limits";
import { MAX_MEETING_SECONDS } from "@/lib/director/transcript";

const run = promisify(execFile);
const WHISPER_DIR = process.env.WHISPER_DIR ?? "/srv/ryurik/whisper";
const exe = process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli";
const BIN = join(WHISPER_DIR, "whisper.cpp/build/bin",exe);
const BIN_GPU = join(WHISPER_DIR, "whisper.cpp/build-vulkan/bin",exe);
const SAMPLE_RATE = 16_000;

export class VoiceRecordingError extends Error {}

export function whisperStatus(model: string, device: "cpu" | "gpu" = "cpu") {
  const modelPath = join(WHISPER_DIR, `ggml-${model}.bin`);
  const bin = device === "gpu" && existsSync(BIN_GPU) ? BIN_GPU : BIN;
  const ffmpeg = (process.env.PATH ?? "").split(delimiter).some(dir =>
    dir && existsSync(join(dir, process.platform === "win32" ? "ffmpeg.exe" : "ffmpeg")));
  return { binary: existsSync(bin), gpuBinary: existsSync(BIN_GPU), model: existsSync(modelPath), modelPath, bin, ffmpeg };
}

type UploadOptions =
  | { uploadedRecording: true; meeting?: false }
  | { uploadedRecording: true; meeting: true; signal: AbortSignal };

/** Speech → text (Russian) with local whisper.cpp. Input: any audio ffmpeg can read. */
export async function transcribe(input: string, model = "small", device: "cpu" | "gpu" = "cpu", options?: UploadOptions): Promise<string> {
  const maxSeconds = options?.meeting ? MAX_MEETING_SECONDS : MAX_VOICE_SECONDS;
  const cancel = options?.meeting ? { signal: options.signal, killSignal: "SIGKILL" as const } : {};
  const st = whisperStatus(model, device);
  if (!st.binary || !st.model) throw new Error("Распознавание речи не установлено на сервере");
  const tmp = await mkdtemp(join(tmpdir(), "ryurik-voice-"));
  try {
    const wav = join(tmp, "a.wav");
    const limits = options ? ["-protocol_whitelist", "file", "-format_whitelist", "aac,aiff,amr,flac,matroska,webm,mov,mp3,ogg,wav"] : [];
    const duration = options ? ["-t", String(maxSeconds + 1)] : [];
    try {
      const decode = options?.meeting ? ["-threads", "2"] : [];
      const strip = options?.meeting ? ["-map_metadata", "-1", "-map_chapters", "-1"] : [];
      await run("ffmpeg", ["-y", "-nostdin", ...limits, ...decode, "-i", input, ...duration, ...strip, "-map", "0:a:0", "-ar", String(SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le", wav], { timeout: 120_000, windowsHide: true, ...cancel });
    } catch (e) {
      if (options?.meeting) options.signal.throwIfAborted();
      if (options && (e as NodeJS.ErrnoException).code !== "ENOENT") throw new VoiceRecordingError("Не удалось открыть аудио. Выберите запись в формате MP3, M4A, OGG, WAV или WebM.");
      throw e;
    }
    // The converted WAV has two bytes per mono sample and a small header.
    if (options && (await stat(wav)).size > (maxSeconds + 0.1) * SAMPLE_RATE * 2) {
      if (options.meeting) throw new VoiceRecordingError("Запись длиннее 30 минут. Разделите её на части.");
      throw new VoiceRecordingError("Запись длиннее трёх минут. Разделите её на части.");
    }
    if (options?.meeting) options.signal.throwIfAborted();
    await run(st.bin, ["-m", st.modelPath, "-l", "ru", "-t", options?.meeting ? "4" : "8", "-nt", "-otxt", "-of", join(tmp, "out"), "-f", wav, ...(device === "cpu" ? ["-ng"] : [])], { timeout: options?.meeting ? 1_800_000 : 600_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...cancel });
    const text = await readFile(join(tmp, "out.txt"), "utf8");
    if (options?.meeting) {
      // Preserve breakpoints for topic search and quotes. Drop only standalone noise labels.
      return text.split(/\r?\n/).map(line => line.trim())
        .filter(line => line && !/^(?:\[[^\]]+\]|\([^)]+\)|продолжение следует[.…]*|спасибо за просмотр[.!]?)$/i.test(line))
        .join("\n");
    }
    return text.replace(/\s+/g, " ").trim();
  } finally {
    await rm(tmp, { recursive: true, force: true, maxRetries: 3 });
  }
}
