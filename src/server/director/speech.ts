import { execFile } from "node:child_process";
import { existsSync } from "node:fs";

type Voice = (text: string) => Promise<Uint8Array>;
const desktop = () => (globalThis as typeof globalThis & { rurikVoiceWindows?: Voice }).rurikVoiceWindows;
const engine = "/usr/bin/espeak-ng";
const systemReady = () => process.env.RURIK_SURFACE === "director" && existsSync(engine);
export const speechReady = () => !!desktop() || systemReady();
let active = 0;

/** UTF-8 is passed in stdin, never as command arguments. No audio is stored on disk. */
export async function renderSpeech(text: string): Promise<Uint8Array | null> {
  if (!text.trim() || text.length > 700 || active >= 2) return null;
  active++;
  try {
    const windows = desktop();
    if (windows) return await windows(text);
    if (!systemReady()) return null;
    return await new Promise<Uint8Array | null>(resolve => {
      const cp = execFile(engine, ["--stdin", "--stdout", "-v", "ru", "-s", "152", "-b", "1"],
        { windowsHide: true, timeout: 12000, maxBuffer: 12000000, encoding: "buffer" }, (err, wav) => {
          if (err || wav.length < 48 || wav.toString("ascii",0,4)!=="RIFF" ||
            wav.toString("ascii",36,40)!=="data") return resolve(null);
          // Streaming synthesis writes sentinel sizes. The browser and Telegram need the actual lengths.
          wav.writeUInt32LE(wav.length-8,4);
          wav.writeUInt32LE(wav.length-44,40);
          resolve(wav);
        });
      cp.stdin?.on("error",()=>resolve(null));
      cp.stdin?.end(text,"utf8");
    });
  } catch { return null; }
  finally { active--; }
}
