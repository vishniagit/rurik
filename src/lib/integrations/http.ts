import { fetch as undiciFetch, ProxyAgent, type RequestInit as UndiciRequestInit } from "undici";

const agents = new Map<string, ProxyAgent>();

/** Shared HTTP(S) proxy agent for services that may be unreachable directly (Anthropic, Telegram). */
export function proxyAgent(proxyUrl?: string | null): ProxyAgent | undefined {
  if (!proxyUrl) return undefined;
  let agent = agents.get(proxyUrl);
  if (!agent) {
    agent = new ProxyAgent(proxyUrl);
    agents.set(proxyUrl, agent);
  }
  return agent;
}

export function httpFetch(url: string, init: UndiciRequestInit = {}, opts: { proxyUrl?: string | null; timeoutMs?: number } = {}) {
  return undiciFetch(url, {
    ...init,
    dispatcher: proxyAgent(opts.proxyUrl),
    signal: AbortSignal.timeout(opts.timeoutMs ?? 15_000),
  });
}

export function networkErrorMessage(e: unknown, host: string): string {
  const err = e as { name?: string; code?: string; cause?: { code?: string } };
  const code = err.cause?.code ?? err.code;
  if (err.name === "TimeoutError" || code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT") return `${host} не отвечает (тайм-аут). Возможно, нужен прокси.`;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return `Не удалось найти ${host} (DNS).`;
  if (code === "ECONNREFUSED") return `${host} отклонил соединение.`;
  if (code === "ECONNRESET") return `Соединение с ${host} сброшено. Возможно, нужен прокси.`;
  return `Нет связи с ${host}.`;
}
