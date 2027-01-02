// Optional Windows smoke test with real offline ASR. It has no access to the
// CRM database, microphone, user recordings, or external speech services.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm, rmdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

assert.equal(process.platform, "win32", "Для контрольной озвучки нужен русский голос Windows.");
const require = createRequire(import.meta.url);
process.env.WHISPER_DIR ||= resolve("../.data/portable/speech");
process.env.PATH = join(process.env.WHISPER_DIR, "ffmpeg") + delimiter + process.env.PATH;
require("tsx/cjs");
const { transcribe, whisperStatus } = require("../../src/server/telegram/transcribe.ts");
const { parse } = require("../../src/lib/director/plan.ts");
const { discussedTasks, confirmableSpeech } = require("../../src/lib/director/voice-tasks.ts");
const { voiceConfirm } = require("../../src/lib/director/types.ts");
const { model, binary, ffmpeg } = whisperStatus("small", "cpu");
assert.ok(model && binary && ffmpeg, "Нужны локальные Whisper small и ffmpeg.");

const ctx = {
  me: "me", people: [{ id: "me", name: "Алекс" }, { id: "iv", name: "Иван Петров" }],
  projectId: null, topic: null, projects: [], records: [], tasks: [],
};
const now = new Date("2027-01-02T10:00:00+03:00");
const folder = await mkdtemp(join(tmpdir(), "rurik-synthetic-"));
const file = join(folder, "control.wav");
async function hear(text) {
  const shell = join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe");
  const wav = execFileSync(shell, ["-NoProfile", "-NonInteractive", "-File", resolve("scripts/windows-speech.ps1")], {
    windowsHide: true, input: Buffer.from(text).toString("base64") + "\n", timeout: 45000, maxBuffer: 12000000,
  });
  await writeFile(file, wav);
  const start = Date.now();
  const words = (await transcribe(file, "small", "cpu", { uploadedRecording:true })).trim();
  console.log("Whisper", Date.now() - start, "ms", words);
  return words;
}

try {
  const first = await hear("Нужно проверить смету.");
  const initial = parse(first, ctx, [], 0, "a", now).items;
  assert.equal(initial.length, 1);
  assert.equal(initial[0].assignee, null);
  assert.deepEqual(initial[0].missing, ["Исполнитель", "Срок"]);
  const name = await hear("Ивану Петрову.");
  const draft = parse(name, ctx, initial, 1, "b", now).items;
  assert.equal(draft.length, 1);
  assert.equal(draft[0].id, initial[0].id);
  assert.equal(draft[0].assignee, "iv");
  assert.match(draft[0].title, /проверить смету/iu);
  assert.deepEqual(draft[0].missing, ["Срок"]);
  const change = await hear("Завтра в пятнадцать.");
  const ready = parse(change, ctx, draft, 1, "c", now).items;
  assert.equal(ready.length, 1);
  assert.equal(ready[0].id, draft[0].id);
  assert.equal(ready[0].assignee, "iv");
  assert.equal(ready[0].date, "2027-01-03");
  assert.equal(ready[0].time, "15:00");
  const yes = await hear("Рюрик, подтверждаю.");
  assert.ok(voiceConfirm.test(yes));
  const selected = [draft[0].id];
  assert.deepEqual(confirmableSpeech(discussedTasks(draft, ready), ready, selected), selected);
  console.log("Windows TTS -> Whisper -> Rurik conversation PASS");
} finally {
  await rm(file, {force:true});
  await rmdir(folder);
}
