import { createHmac, timingSafeEqual } from "node:crypto";

export type WebAppUser = { id: number; first_name?: string; last_name?: string; username?: string };

/**
 * Telegram Mini App launch data (initData) → its user, if Telegram signed it for this bot and it is fresh.
 * secret = HMAC_SHA256(key "WebAppData", bot token); hash = hex HMAC_SHA256(secret, every other field as «key=value»,
 * sorted by key, joined by \n). `signature` (newer clients) is one of those fields — it stays in the string.
 */
export function verifyInitData(initData: string, botToken: string, maxAgeSec = 3600, now = Date.now()) {
  if (!initData || initData.length > 8192 || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;
  const check = [...params.entries()].filter(([k]) => k !== "hash").sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(check).digest();
  const given = Buffer.from(hash, "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const authDate = Number(params.get("auth_date"));
  if (!Number.isInteger(authDate) || authDate * 1000 < now - maxAgeSec * 1000 || authDate * 1000 > now + 60_000) return null;
  let user: WebAppUser;
  try { user = JSON.parse(params.get("user") ?? "null") as WebAppUser; } catch { return null; }
  if (!user || !Number.isSafeInteger(user.id)) return null;
  return { user, hash, authDate };
}

/** The same signing, for tests and the e2e fake: what Telegram would send. */
export function signInitData(fields: Record<string, string>, botToken: string) {
  const check = Object.entries(fields).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const hash = createHmac("sha256", secret).update(check).digest("hex");
  return new URLSearchParams({ ...fields, hash }).toString();
}
