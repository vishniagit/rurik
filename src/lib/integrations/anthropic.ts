import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { fetch as undiciFetch } from "undici";
import { networkErrorMessage, proxyAgent } from "./http";

export const AI_MODELS = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 — точнее всего (рекомендуется)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 — быстрее и дешевле" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 — самый дешёвый" },
] as const;

export function anthropicClient(apiKey: string, proxyUrl?: string | null) {
  const dispatcher = proxyAgent(proxyUrl);
  return new Anthropic({
    apiKey,
    maxRetries: 1,
    timeout: 20_000,
    ...(dispatcher
      ? { fetch: ((url: string, init: object) => undiciFetch(url, { ...init, dispatcher })) as unknown as typeof fetch }
      : {}),
  });
}

/** Cheap check: fetch the model's metadata (no tokens spent). */
export async function checkAnthropic(apiKey: string, model: string, proxyUrl?: string | null) {
  try {
    const m = await anthropicClient(apiKey, proxyUrl).models.retrieve(model);
    return { ok: true, message: `Ключ работает, модель ${m.display_name ?? m.id} доступна.` };
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return { ok: false, message: "Ключ не принят Anthropic (401). Проверьте, что он скопирован полностью." };
    if (e instanceof Anthropic.PermissionDeniedError) return { ok: false, message: "Доступ запрещён (403). Если это ограничение по региону — укажите прокси." };
    if (e instanceof Anthropic.NotFoundError) return { ok: false, message: `Модель ${model} недоступна для этого ключа.` };
    if (e instanceof Anthropic.RateLimitError) return { ok: false, message: "Превышен лимит запросов (429). Попробуйте через минуту." };
    if (e instanceof Anthropic.APIConnectionError) return { ok: false, message: networkErrorMessage(e.cause ?? e, "api.anthropic.com") };
    if (e instanceof Anthropic.APIError) return { ok: false, message: `Ошибка Anthropic ${e.status ?? ""}: ${e.message}`.trim() };
    return { ok: false, message: networkErrorMessage(e, "api.anthropic.com") };
  }
}
