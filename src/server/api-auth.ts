import { directorOnly } from "@/lib/portal.mjs";
import { auth } from "@/lib/auth";
import { mustEnroll2fa } from "@/lib/auth/policy";

/** Session user for route handlers; refused while mandatory 2FA isn't set up (same rule as pages and actions). */
export async function apiUser(req: Request) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s || s.user.banned || (directorOnly() && s.user.role !== "admin")) return null;
  if (await mustEnroll2fa(s.user as { twoFactorEnabled?: boolean | null })) return null;
  if (directorOnly()) {
    const url = new URL(req.url);
    const reading = req.method === "GET" && url.pathname === "/api/director" &&
      ["settings", "projects"].includes(url.searchParams.get("review") ?? "");
    if (!reading && await (await import("@/server/director/review")).reviewRole(s.user.id) === "viewer") return null;
  }
  return s.user;
}
