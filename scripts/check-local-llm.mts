import { localChat, LocalError } from "../src/server/assistant/local-model.ts";

try {
  const {text,model}=await localChat([
    {role:"system",content:'Тест связи. Ответь только JSON {"answer":"OK","action":"none"}.'},
    {role:"user",content:"Проверка соединения."},
  ]);
  if(!text.trim())throw new Error();
  console.log("Локальная LLM • 10.77.0.4:8888/v1 • ответ получен • "+model.replace(/[\r\n]/g," ").slice(0,200));
} catch(e) {
  console.error(e instanceof LocalError?e.message:"Не удалось проверить локальный API.");
  process.exitCode=1;
}
