import "server-only";
import { directorOnly } from "@/lib/portal.mjs";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from ".";
import { isRole, type Role } from "./permissions";
import { mustEnroll2fa } from "./policy";

export { mustEnroll2fa };

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: Role;
  timezone: string;
  twoFactorEnabled: boolean;
  directorViewer?: boolean;
};

export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || session.user.banned) return null;
  const role = isRole(session.user.role) ? session.user.role : "manager";
  if (directorOnly() && role !== "admin") return null;
  return {
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    image: session.user.image ?? null,
    role,
    timezone: (session.user as { timezone?: string }).timezone ?? "Europe/Moscow",
    twoFactorEnabled: !!(session.user as { twoFactorEnabled?: boolean | null }).twoFactorEnabled,
    directorViewer: directorOnly() && (await (await import("@/server/director/review")).reviewRole(session.user.id)) === "viewer",
  };
});

const SECURITY_PAGE = "/settings/security";


/**
 * Signed-in user, or redirect. While mandatory 2FA is pending, only the *render* of the security page passes;
 * every server action (they carry a Next-Action header) is refused — enrolment actions use requireUserForEnrollment().
 */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  if (await mustEnroll2fa(user)) {
    if (directorOnly()) redirect("/login?enroll=1");
    const h = await headers();
    const isPageRender = !h.get("next-action") && (h.get("x-ryurik-path") ?? "") === SECURITY_PAGE;
    if (!isPageRender) redirect(`${SECURITY_PAGE}?required=1`);
  }
  if (user.directorViewer) {
    const h = await headers();
    if (h.get("next-action") || h.get("x-ryurik-path") !== "/m") redirect("/m");
  }
  return user;
}

/** For the few actions a user needs to enrol in 2FA (security page): signed in is enough. */
export async function requireUserForEnrollment(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For actions that change data: observers (read-only role) are sent back with a notice. */
export async function requireWriter(): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.directorViewer) redirect("/m");
  if (user.role === "observer") redirect("/dashboard?readonly=1");
  return user;
}

export async function requireRole(role: Role): Promise<CurrentUser> {
  const user = await requireUser();
  if (user.role !== role) redirect("/inbox?forbidden=1");
  return user;
}

export function hasRole(user: Pick<CurrentUser, "role">, role: Role) {
  return user.role === role;
}
