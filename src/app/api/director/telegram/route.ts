import { directorOnly } from "@/lib/portal.mjs";
import { BotTokenConflict } from "@/lib/settings/store";
import { apiUser } from "@/server/api-auth";
import { BotSetupError, botCommand, configureBot, readBotState } from "@/server/director-telegram/config";

const json = (body:unknown, status=200) => Response.json(body, {
  status, headers:{"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"},
});
const denied = () => json({error:"Нет доступа к настройке бота."},403);
const maxBytes = 2048;

async function readBody(req: Request): Promise<unknown> {
  const stated = req.headers.get("content-length");
  if (stated !== null && (!/^\d+$/.test(stated) || Number(stated) > maxBytes))
    throw new BotSetupError("Недопустимый размер запроса.",413);
  const reader = req.body?.getReader();
  if (!reader) return null;
  const buffer = new Uint8Array(maxBytes);
  let length = 0;
  try {
    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (length + value.byteLength > maxBytes) {
        void reader.cancel().catch(()=>{});
        throw new BotSetupError("Недопустимый размер запроса.",413);
      }
      buffer.set(value,length);
      length += value.byteLength;
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length))); }
  catch { return null; }
}

async function route(req:Request) {
  if (!directorOnly()) return json({error:"Недоступно в этом кабинете."},404);
  try {
    const origin = new URL(process.env.APP_URL || req.url);
    if (origin.protocol !== "https:" && !["localhost","127.0.0.1","[::1]"].includes(origin.hostname))
      return json({error:"Для настройки Telegram откройте кабинет через HTTPS или на этом компьютере."},403);
    const site = req.headers.get("sec-fetch-site");
    if ((site && site !== "same-origin" && site !== "none") ||
      (req.method === "POST" && req.headers.get("origin") !== origin.origin)) return denied();
    const actor = await apiUser(req);
    if (actor?.role !== "admin") return denied();
    if (req.method === "GET") return json({bot:await readBotState(actor.id)});
    if (!/^application\/json(?:;|$)/i.test(req.headers.get("content-type") ?? "")) return json({error:"Нужен JSON."},415);
    const command = botCommand.safeParse(await readBody(req));
    if (!command.success) return json({error:"Проверьте токен из @BotFather и обновите настройки."},400);
    return json(await configureBot(actor.id, command.data));
  } catch (e) {
    if (e instanceof BotSetupError) return json({error:e.message},e.status);
    if (e instanceof BotTokenConflict) return json({error:e.message},409);
    return json({error:"Не удалось проверить настройки. Повторите через минуту."},503);
  }
}

export async function GET(req: Request) { return route(req); }
export async function POST(req: Request) { return route(req); }
