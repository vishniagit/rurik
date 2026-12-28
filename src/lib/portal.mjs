// Select the access boundary from process configuration, never from a browser header.
export const directorOnly = () => process.env.RURIK_SURFACE === "director";
export const crmOnly = () => process.env.RURIK_SURFACE === "crm";
export const directorCookie = "rurik-leader";
export const isWorkspace = (path) => path === "/m" || path.startsWith("/m/");
const publicFiles = ["/login", "/offline", "/favicon.ico", "/rurik-legal.webp", "/rurik-voice.js", "/leader.webmanifest", "/director.webmanifest", "/manifest.webmanifest", "/robots.txt", "/sw.js"];
const authPaths = ["/api/auth/sign-in/email", "/api/auth/sign-out", "/api/auth/get-session", "/api/auth/two-factor/verify-totp", "/api/auth/two-factor/verify-backup-code"];
export function portalPath(path) {
  if (crmOnly()) return !isWorkspace(path) && !/^\/api\/(director|m)(\/|$)/.test(path);
  if (!directorOnly()) return true;
  return ["/", "/m", "/m/tasks", "/m/observe", "/api/director", "/api/director/observe", "/api/director/telegram", "/api/director/transcript", "/api/version", "/api/m/voice", "/api/inbox/voice", ...publicFiles, ...authPaths].includes(path) ||
    path.startsWith("/_next/static/") || path.startsWith("/icons/");
}
