import { directorCookie, directorOnly } from "@/lib/portal.mjs";
import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { admin, twoFactor } from "better-auth/plugins";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { ac, roles } from "./permissions";
import { telegramLogin } from "./telegram-plugin";
import { isOwnHost } from "@/server/network/addresses";

export const auth = betterAuth({
  appName: "Рюрик",
  baseURL: process.env.APP_URL,
  secret: directorOnly() && process.env.BETTER_AUTH_SECRET
    ? createHmac("sha256", process.env.BETTER_AUTH_SECRET).update("rurik/director/session/v1").digest("hex")
    : process.env.BETTER_AUTH_SECRET,
  databaseHooks: directorOnly() ? {
    session: {create:{before: async (s) => {
      const [u]=await db.select({role:schema.user.role,banned:schema.user.banned}).from(schema.user).where(eq(schema.user.id,s.userId));
      if (!u || u.banned || u.role!=="admin") return false;
      return {data:s};
    }}}
  } : undefined,
  // Besides APP_URL: the same computer opened by any of its addresses or its «.local» name. Names from public DNS
  // are not accepted, so another site cannot pose as Рюрик.
  trustedOrigins: (request) => {
    const own = request?.headers.get("host") ?? "";
    return [
      process.env.APP_URL ?? "http://localhost:3000",
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      ...(own && isOwnHost(own) ? [`http://${own}`, `https://${own}`] : []),
    ];
  },
  database: drizzleAdapter(db, { provider: "pg", schema, usePlural: false }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 10,
    maxPasswordLength: 128,
  },
  user: {
    additionalFields: {
      timezone: { type: "string", required: false, defaultValue: "Europe/Moscow", input: false },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 100,
    storage: "memory",
    customRules: {
      // E2E runs log in many times from one IP; production keeps the strict limit.
      "/sign-in/email": { window: 60, max: process.env.RYURIK_E2E === "1" ? 1000 : 5 },
      // The Telegram flow: the page polls every 2 seconds, then signs in once.
      "/telegram-login/status": false,
      "/sign-in/username": { window: 60, max: process.env.RYURIK_E2E === "1" ? 1000 : 10 },
    },
  },
  advanced: {
    cookiePrefix: directorOnly() ? directorCookie : "better-auth",
    useSecureCookies: (process.env.APP_URL ?? "").startsWith("https://"),
    ipAddress: { ipAddressHeaders: ["x-forwarded-for", "x-real-ip"] },
  },
  plugins: [
    admin({
      ac,
      roles,
      defaultRole: "manager",
      adminRoles: ["admin"],
      bannedUserMessage: "Учётная запись отключена. Обратитесь к администратору.",
    }),
    twoFactor({
      issuer: "Рюрик",
      totpOptions: { digits: 6, period: 30 },
      backupCodeOptions: { amount: 10, length: 10 },
    }),
    telegramLogin(),
    nextCookies(),
  ],
});

export type Session = typeof auth.$Infer.Session;
