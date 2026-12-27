import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { promisify } from "node:util";
import { MAX_VOICE_SECONDS } from "@/lib/voice/limits";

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

/** Speech → text (Russian) with local whisper.cpp. Input: any audio ffmpeg can read. */
export async function transcribe(input: string, model = "small", device: "cpu" | "gpu" = "cpu", options?: { uploadedRecording: true }): Promise<string> {
  const st = whisperStatus(model, device);
  if (!st.binary || !st.model) throw new Error("Распознавание речи не установлено на сервере");
  const tmp = await mkdtemp(join(tmpdir(), "ryurik-voice-"));
  try {
    const wav = join(tmp, "a.wav");
    const limits = options ? ["-protocol_whitelist", "file", "-format_whitelist", "aac,aiff,amr,flac,matroska,webm,mov,mp3,ogg,wav"] : [];
    const duration = options ? ["-t", String(MAX_VOICE_SECONDS + 1)] : [];
    try {
      await run("ffmpeg", ["-y", "-nostdin", ...limits, "-i", input, ...duration, "-map", "0:a:0", "-ar", String(SAMPLE_RATE), "-ac", "1", "-c:a", "pcm_s16le", wav], { timeout: 120_000, windowsHide: true });
    } catch (e) {
      if (options && (e as NodeJS.ErrnoException).code !== "ENOENT") throw new VoiceRecordingError("Не удалось открыть аудио. Выберите запись в формате MP3, M4A, OGG, WAV или WebM.");
      throw e;
    }
    // The converted WAV has two bytes per mono sample and a small header.
    if (options && (await stat(wav)).size > (MAX_VOICE_SECONDS + 0.1) * SAMPLE_RATE * 2) {
      throw new VoiceRecordingError("Запись длиннее трёх минут. Разделите её на части.");
    }
    await run(st.bin, ["-m", st.modelPath, "-l", "ru", "-t", "8", "-nt", "-otxt", "-of", join(tmp, "out"), "-f", wav, ...(device === "cpu" ? ["-ng"] : [])], { timeout: 600_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    return (await readFile(join(tmp, "out.txt"), "utf8")).replace(/\s+/g, " ").trim();
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
