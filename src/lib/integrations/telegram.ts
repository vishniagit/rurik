import "server-only";
import { httpFetch, networkErrorMessage } from "./http";

type GetMe = { ok: boolean; result?: { username: string; first_name: string }; description?: string; error_code?: number };

export async function checkTelegram(token: string, proxyUrl?: string | null) {
  try {
    const root = process.env.TELEGRAM_API_ROOT ?? "https://api.telegram.org";
    const res = await httpFetch(`${root}/bot${token}/getMe`, {}, { proxyUrl });
    const body = (await res.json()) as GetMe;
    if (body.ok && body.result) {
      return { ok: true, username: body.result.username, name: body.result.first_name, message: `Бот @${body.result.username} на связи.` };
    }
    if (body.error_code === 401 || body.error_code === 404) return { ok: false, message: "Telegram не принял токен. Скопируйте его из @BotFather заново." };
    return { ok: false, message: `Telegram ответил ошибкой: ${body.description ?? res.status}` };
  } catch (e) {
    return { ok: false, message: networkErrorMessage(e, "api.telegram.org") };
  }
}
