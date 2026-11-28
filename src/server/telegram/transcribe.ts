import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const WHISPER_DIR = process.env.WHISPER_DIR ?? "/srv/ryurik/whisper";
const BIN = join(WHISPER_DIR, "whisper.cpp/build/bin/whisper-cli");
const BIN_GPU = join(WHISPER_DIR, "whisper.cpp/build-vulkan/bin/whisper-cli");

export function whisperStatus(model: string, device: "cpu" | "gpu" = "cpu") {
  const modelPath = join(WHISPER_DIR, `ggml-${model}.bin`);
  const bin = device === "gpu" && existsSync(BIN_GPU) ? BIN_GPU : BIN;
  return { binary: existsSync(bin), gpuBinary: existsSync(BIN_GPU), model: existsSync(modelPath), modelPath, bin };
}

/** Speech → text (Russian) with local whisper.cpp. Input: any audio ffmpeg can read. */
export async function transcribe(input: string, model = "small", device: "cpu" | "gpu" = "cpu"): Promise<string> {
  const st = whisperStatus(model, device);
  if (!st.binary || !st.model) throw new Error("Распознавание речи не установлено на сервере");
  const tmp = await mkdtemp(join(tmpdir(), "ryurik-voice-"));
  try {
    const wav = join(tmp, "a.wav");
    await run("ffmpeg", ["-y", "-i", input, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", wav], { timeout: 120_000 });
    await run(st.bin, ["-m", st.modelPath, "-l", "ru", "-t", "8", "-nt", "-otxt", "-of", join(tmp, "out"), "-f", wav, ...(device === "cpu" ? ["-ng"] : [])], { timeout: 600_000, maxBuffer: 16 * 1024 * 1024 });
    return (await readFile(join(tmp, "out.txt"), "utf8")).replace(/\s+/g, " ").trim();
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
}
