import { directorOnly } from "@/lib/portal.mjs";
import { auth } from "@/lib/auth";
import { mustEnroll2fa } from "@/lib/auth/policy";

/** Session user for route handlers; refused while mandatory 2FA isn't set up (same rule as pages and actions). */
export async function apiUser(req: Request) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s || s.user.banned || (directorOnly() && s.user.role !== "admin")) return null;
  if (await mustEnroll2fa(s.user as { twoFactorEnabled?: boolean | null })) return null;
  return s.user;
}
