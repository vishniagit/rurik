// Select the access boundary from process configuration, never from a browser header.
export const directorOnly = () => process.env.RURIK_SURFACE === "director";
// CompDeb's main web process can start without RURIK_SURFACE. Only the dedicated
// director process may serve the workspace, including on an older installation.
export const crmOnly = () => !directorOnly();
export const directorCookie = "rurik-leader";
export const isWorkspace = (path) => path === "/m" || path.startsWith("/m/");
const publicFiles = ["/login", "/offline", "/favicon.ico", "/rurik-legal.webp", "/rurik-voice.js", "/leader.webmanifest", "/director.webmanifest", "/manifest.webmanifest", "/robots.txt", "/sw.js"];
const authPaths = ["/api/auth/sign-in/email", "/api/auth/sign-out", "/api/auth/get-session", "/api/auth/two-factor/verify-totp", "/api/auth/two-factor/verify-backup-code"];
export function portalPath(path) {
  if (crmOnly()) {
    const route = path.replace(/\.rsc$/, "");
    return !isWorkspace(route) && !/^\/(?:api\/(?:director|m)|settings\/leader|(?:leader|director)\.webmanifest)(?:\/|$)/.test(route);
  }
  return ["/", "/m", "/m/tasks", "/api/director", "/api/director/telegram", "/api/director/transcript", "/api/version", "/api/m/voice", "/api/inbox/voice", ...publicFiles, ...authPaths].includes(path) ||
    path.startsWith("/_next/static/") || path.startsWith("/icons/");
}

export function loginDestination(next) {
  if (directorOnly()) return next === "/m/tasks" ? "/m/tasks" : "/m";
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return "/dashboard";
  try {
    const url = new URL(next, "https://crm.invalid");
    if (url.origin === "https://crm.invalid" && portalPath(decodeURIComponent(url.pathname))) return next;
  } catch {
    // Ignore malformed bookmarks.
  }
  return "/dashboard";
}
