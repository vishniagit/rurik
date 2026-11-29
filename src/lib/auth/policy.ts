import { getSetting } from "@/lib/settings/store";

/** True when the team requires 2FA and this user hasn't enrolled yet. Safe to import from the worker. */
export async function mustEnroll2fa(u: { twoFactorEnabled?: boolean | null }) {
  if (u.twoFactorEnabled) return false;
  return (await getSetting("security")).value.require2fa;
}
