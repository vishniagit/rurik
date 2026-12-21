import "server-only";
import { cache } from "react";
import { getSetting } from "@/lib/settings/store";

/** Whether AI is switched on and has a key; without it the interface shows no AI features at all. */
export const aiReady = cache(async () => {
  const ai = await getSetting("ai");
  const on = ai.value.enabled && !!ai.secret.apiKey;
  return { on, assistant: process.env.RURIK_LOCAL_LLM==="1" || (on && ai.value.assistantEnabled) };
});
