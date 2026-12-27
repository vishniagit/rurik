import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { transcribe } from "../src/server/telegram/transcribe.ts";
import { renderSpeech } from "../src/server/director/speech.ts";
import { getSetting } from "../src/lib/settings/store.ts";

// Use a synthetic phrase, never customer audio, a microphone, or a chat account.
const dir = await mkdtemp(join(tmpdir(),"rurik-speech-test-"));
let code = 1;
try {
  const {value} = await getSetting("telegram");
  const wav = await renderSpeech("Добрый день. Пожалуйста, проверьте договор и пришлите отчёт завтра утром.");
  if (!wav || wav.length < 10000) throw Error();
  console.log("Синтез русской речи проверен.");
  const file=join(dir,"example.wav");
  await writeFile(file,wav,{mode:0o600});
  const text=(await transcribe(file,value.whisperModel,value.whisperDevice,{uploadedRecording:true})).toLowerCase().replaceAll("ё","е");
  if(["договор","отчет","завтра","утром"].filter(word=>text.includes(word)).length < 2) throw Error();
  console.log("Whisper распознал контрольную русскую фразу.");
  code=0;
} catch {
  console.error("Тест синтеза и распознавания не прошёл. В кабинете проверьте микрофон и озвучку.");
} finally {
  await rm(dir,{recursive:true,force:true});
}
process.exit(code);
