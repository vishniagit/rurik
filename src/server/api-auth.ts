import { auth } from "@/lib/auth";

export async function apiUser(req: Request) {
  const s = await auth.api.getSession({ headers: req.headers });
  if (!s || s.user.banned) return null;
  return s.user;
}
