import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import QRCode from "qrcode";
import { claimLogin, createLoginRequest, LOGIN_TTL, loginStatus, miniAppLogin } from "@/server/telegram/login";

const COOKIE = "ryurik.tg_login";

type Ctx = { getSignedCookie: (name: string, secret: string) => Promise<string | false | null | undefined>; context: { secret: string } };

async function pending(ctx: Ctx) {
  const value = await ctx.getSignedCookie(COOKIE, ctx.context.secret);
  const [id, secret] = (value || "").split(".");
  return id && secret ? { id, secret } : null;
}

/**
 * Sign-in confirmed in the team's Telegram bot, or opened from its Mini App. The final step is registered under
 * «/sign-in/username» on purpose:
 * the twoFactor plugin guards that path, so people with two-factor login are still asked for their code.
 * (The username plugin, which owns that path, is not used.)
 */
export const telegramLogin = () => ({
  id: "telegram-login",
  endpoints: {
    telegramLoginStart: createAuthEndpoint("/telegram-login/start", { method: "POST", requireHeaders: true }, async (ctx) => {
      // No cookie yet, so the library does not check the origin itself: other sites must not start requests.
      const origin = ctx.headers?.get("origin");
      if (!origin || !ctx.context.isTrustedOrigin(origin)) throw new APIError("FORBIDDEN", { message: "Недопустимый источник запроса" });
      const ip = ctx.headers?.get("x-forwarded-for")?.split(",")[0].trim() ?? "";
      const r = await createLoginRequest({ ip, userAgent: ctx.headers?.get("user-agent") ?? null });
      if (!r) throw new APIError("BAD_REQUEST", { message: "Вход через Telegram не настроен" });
      if (r === "busy") throw new APIError("TOO_MANY_REQUESTS", { message: "Слишком много попыток. Подождите минуту." });
      await ctx.setSignedCookie(COOKIE, `${r.id}.${r.secret}`, ctx.context.secret, {
        httpOnly: true, sameSite: "lax", path: "/", maxAge: LOGIN_TTL, secure: !!ctx.context.options.advanced?.useSecureCookies,
      });
      return ctx.json({ url: r.url, code: r.code, qr: await QRCode.toDataURL(r.url, { margin: 1, width: 240 }), expiresIn: LOGIN_TTL });
    }),
    telegramLoginStatus: createAuthEndpoint("/telegram-login/status", { method: "GET", requireHeaders: true }, async (ctx) => {
      const p = await pending(ctx);
      return ctx.json({ status: p ? await loginStatus(p.id, p.secret) : "expired" });
    }),
    telegramSignIn: createAuthEndpoint("/sign-in/username", { method: "POST", requireHeaders: true }, async (ctx) => {
      // Two ways in, both under this path (two-factor still applies): launch data of the Telegram Mini App,
      // or the number confirmed in the bot (signed cookie from /telegram-login/start).
      const initData = typeof (ctx.body as { initData?: unknown } | undefined)?.initData === "string" ? (ctx.body as { initData: string }).initData : null;
      const p = initData ? null : await pending(ctx);
      const userId = initData ? await miniAppLogin(initData) : p ? await claimLogin(p.id, p.secret) : null;
      const user = userId ? await ctx.context.internalAdapter.findUserById(userId) : null;
      if (!user || (user as { banned?: boolean }).banned) throw new APIError("UNAUTHORIZED", { message: "Вход не подтверждён. Начните заново." });
      const session = await ctx.context.internalAdapter.createSession(user.id);
      if (!session) throw new APIError("INTERNAL_SERVER_ERROR", { message: "Не удалось войти" });
      await setSessionCookie(ctx, { session, user });
      ctx.setCookie(COOKIE, "", { path: "/", maxAge: 0 });
      const { audit } = await import("@/server/activity");
      // Recorded before a possible two-factor step: it says the bot confirmed, not that a session exists.
      await audit(user.id, initData ? "auth.telegram_miniapp" : "auth.telegram_confirmed", "user", user.id, {});
      return ctx.json({ ok: true });
    }),
  },
  rateLimit: [{ pathMatcher: (path: string) => path === "/telegram-login/start", window: 60, max: process.env.RYURIK_E2E === "1" ? 1000 : 10 }],
}) satisfies BetterAuthPlugin;
