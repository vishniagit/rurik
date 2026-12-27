import "server-only";
import { httpFetch, networkErrorMessage } from "./http";

type GetMe = { ok: boolean; result?: { id: number; is_bot: boolean; username: string; first_name: string }; error_code?: number };

export async function checkTelegram(token: string, proxyUrl?: string | null, requirePolling = false) {
  try {
    const root = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
    const request = (method: string) => httpFetch(`${root}/bot${token}/${method}`, { redirect: "error" }, { proxyUrl });
    const res = await request("getMe");
    const body = (await res.json().catch(() => null)) as GetMe | null;
    if (res.status === 401 || body?.error_code === 401 || body?.error_code === 404) {
      return { ok: false, message: "Telegram не принял токен. Скопируйте его из @BotFather заново." };
    }
    if (!res.ok || !body?.ok) return { ok: false, message: `Telegram не подтвердил подключение (HTTP ${res.status}).` };
    const bot = body.result;
    if (!bot?.is_bot || String(bot.id) !== token.split(":")[0] || !bot.username) {
      return { ok: false, message: "Telegram не подтвердил данные этого бота." };
    }
    if (requirePolling) {
      const hook = await request("getWebhookInfo");
      const info = await hook.json().catch(() => null) as { ok?: boolean; result?: { url?: string } } | null;
      if (!hook.ok || !info?.ok || typeof info.result?.url !== "string") {
        return { ok: false, message: "Не удалось проверить, как бот получает сообщения. Повторите проверку." };
      }
      if (info.result.url) return { ok: false, message: "Бот уже передаёт сообщения другому сервису через webhook. Выберите отдельного бота." };
    }
    return { ok: true, username: bot.username, name: bot.first_name, message: `Бот @${bot.username} на связи.` };
  } catch (e) {
    const err = e as { name?: string; code?: string; cause?: { code?: string } };
    const code = err?.cause?.code ?? err?.code;
    if (err?.name === "TimeoutError" || code === "UND_ERR_CONNECT_TIMEOUT" || code === "ETIMEDOUT") {
      return { ok: false, message: proxyUrl
        ? "Сервер Рюрика не дождался ответа Telegram через прокси. Проверьте адрес прокси и его доступность с сервера."
        : "Сервер Рюрика не дождался ответа api.telegram.org. Проверьте доступ с сервера к порту 443 или укажите HTTP-прокси." };
    }
    return { ok: false, message: networkErrorMessage(e ?? {}, "api.telegram.org") };
  }
}
