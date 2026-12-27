import { testLocalModel, LocalError } from "../src/server/assistant/local-model.ts";

try {
  const {model,ms}=await testLocalModel();
  console.log("ИИ прошёл контрольную задачу за "+ms+" мс • "+model.replace(/[\r\n]/g," ").slice(0,200));
} catch(e) {
  console.error(e instanceof LocalError?e.message:"Не удалось проверить локальный API.");
  process.exitCode=1;
}
