/**
 * «Войти через Telegram» without a public domain: the login page creates a short request, the person opens the team
 * bot from their linked account and picks the number shown on the screen. Shared by the web app and the bot process.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { telegramAccount, user } from "@/db/schema";
import { redis } from "@/lib/redis";
import { getSetting } from "@/lib/settings/store";
import { describeAgent } from "@/lib/user-agent";

export const LOGIN_TTL = 300;
type Request = {
  secretHash: string; code: number; options: number[]; ip: string; agent: string;
  status: "pending" | "approved" | "denied"; chatId?: number; userId?: string;
};

const key = (id: string) => `ryurik:tg:login:${id}`;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const read = async (id: string): Promise<Request | null> => {
  if (!/^[A-Za-z0-9_-]{16}$/.test(id)) return null;
  const raw = await redis().get(key(id));
  return raw ? (JSON.parse(raw) as Request) : null;
};
/** Only an existing request is updated, and its lifetime does not grow. */
const write = (id: string, r: Request) => redis().set(key(id), JSON.stringify(r), "KEEPTTL", "XX");

/** The bot's name when login through it is possible, otherwise null. */
export async function telegramLoginBot() {
  const tg = await getSetting("telegram");
  return tg.value.webLogin && tg.secret.token && tg.value.botUsername ? tg.value.botUsername : null;
}

export async function createLoginRequest(meta: { ip: string; userAgent: string | null }) {
  const bot = await telegramLoginBot();
  if (!bot) return null;
  // A cap for everyone together: the address of an unknown visitor cannot be trusted.
  const minute = `ryurik:tg:login-rate:${Math.floor(Date.now() / 60_000)}`;
  const n = await redis().incr(minute);
  if (n === 1) await redis().expire(minute, 120);
  if (n > 60) return "busy" as const;
  const id = randomBytes(12).toString("base64url");
  const secret = randomBytes(24).toString("base64url");
  const numbers = new Set<number>();
  while (numbers.size < 4) numbers.add(randomInt(10, 100));
  const options = [...numbers];
  const request: Request = {
    secretHash: hash(secret), code: options[randomInt(0, 4)], options, // The header can be written by the visitor: shown only when it really is an address.
    ip: isIP(meta.ip) ? meta.ip : "", agent: describeAgent(meta.userAgent), status: "pending",
  };
  await redis().set(key(id), JSON.stringify(request), "EX", LOGIN_TTL);
  return { id, secret, code: request.code, url: `https://t.me/${bot}?start=login_${id}` };
}

/** The request of this browser: the secret from its cookie must match. */
async function owned(id: string, secret: string) {
  const r = await read(id);
  return r && timingSafeEqual(Buffer.from(r.secretHash), Buffer.from(hash(secret))) ? r : null;
}

export async function loginStatus(id: string, secret: string) {
  return (await owned(id, secret))?.status ?? "expired";
}

/** One-time: the user who approved this browser's request, or null. */
export async function claimLogin(id: string, secret: string) {
  if ((await owned(id, secret))?.status !== "approved" || !(await telegramLoginBot())) return null;
  const raw = await redis().getdel(key(id));
  const r = raw ? (JSON.parse(raw) as Request) : null;
  // Unlinked or re-linked since the approval: the approval no longer counts.
  return r?.userId && r.chatId && (await linked(r.chatId))?.userId === r.userId ? r.userId : null;
}

async function linked(chatId: number) {
  const [row] = await db.select({ userId: user.id, name: user.name, banned: user.banned }).from(telegramAccount)
    .innerJoin(user, eq(user.id, telegramAccount.userId)).where(eq(telegramAccount.chatId, chatId));
  return row && !row.banned ? row : null;
}

const STALE = "Эта ссылка для входа устарела. Нажмите «Войти через Telegram» на странице входа ещё раз.";

/** Bot side of /start login_<id>: what to answer, with the numbers to choose from. */
export async function offerLogin(chatId: number, id: string): Promise<{ text: string; options?: number[] }> {
  if (!(await telegramLoginBot())) return { text: "Вход через Telegram выключен администратором." };
  const r = await read(id);
  if (!r || r.status !== "pending" || (r.chatId && r.chatId !== chatId)) return { text: STALE };
  const u = await linked(chatId);
  if (!u) return { text: "Этот Telegram не привязан к учётной записи. Попросите администратора прислать приглашение." };
  await write(id, { ...r, chatId });
  return {
    text: `Вход в Рюрик как ${u.name}.\nУстройство: ${r.agent}${r.ip ? `, адрес ${r.ip}` : ""}\n\nНажмите число, которое видите на экране входа.\n\n⚠️ Если вы сами сейчас не нажимали «Войти через Telegram», а ссылку или число вам прислали — это обман: нажмите «Это не я».`,
    options: r.options,
  };
}

/** Bot side of a button press: `choice` is a number or "no". */
export async function answerLogin(chatId: number, id: string, choice: string) {
  const r = await read(id);
  if (!r || r.status !== "pending" || r.chatId !== chatId) return { text: STALE };
  const u = await linked(chatId);
  if (!u) return { text: STALE };
  if (choice !== String(r.code)) {
    await write(id, { ...r, status: "denied" });
    return { text: choice === "no" ? "Вход отклонён. Если это были не вы, сообщите администратору." : "Число не совпало — вход отклонён. Начните заново на странице входа." };
  }
  await write(id, { ...r, status: "approved", userId: u.userId });
  return { text: `✅ Вход подтверждён (${r.agent}). Вернитесь в браузер.\nЕсли это были не вы: Рюрик → Настройки → Безопасность — завершите сеансы и сообщите администратору.` };
}

/** How long a Mini App launch may be used to sign in (Telegram makes new launch data on every opening). */
export const MINIAPP_MAX_AGE = 3600;

/**
 * Sign-in from the Telegram Mini App: launch data signed for our bot → the Рюрик user linked to that Telegram account.
 * Each launch string works once (a leaked one cannot be replayed). Off when «вход через Telegram» is off.
 * Banned users and the two-factor step are handled by the caller (the /sign-in/username endpoint).
 */
export async function miniAppLogin(initData: string): Promise<string | null> {
  const tg = await getSetting("telegram");
  if (!tg.value.webLogin || !tg.secret.token) return null;
  const { verifyInitData } = await import("@/lib/telegram/init-data");
  const v = verifyInitData(initData, tg.secret.token, MINIAPP_MAX_AGE);
  if (!v) return null;
  const fresh = await redis().set(`ryurik:tg:initdata:${v.hash}`, "1", "EX", MINIAPP_MAX_AGE + 120, "NX");
  if (fresh !== "OK") return null;
  const [acc] = await db.select({ userId: telegramAccount.userId }).from(telegramAccount).where(eq(telegramAccount.chatId, v.user.id));
  return acc?.userId ?? null;
}
