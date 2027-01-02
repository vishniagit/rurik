import { directorCookie, directorOnly, portalPath } from "@/lib/portal.mjs";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const PUBLIC_PATHS = ["/login", "/offline", "/leader.webmanifest", "/director.webmanifest"];

const APP_URL = process.env.APP_URL ? new URL(process.env.APP_URL) : null;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if(!portalPath(pathname))return new NextResponse(null,{status:404});
  if(directorOnly() && pathname==="/")return NextResponse.redirect(new URL("/m",request.url));
  // Once Рюрик runs on its HTTPS domain, old http://10.77.0.14:3000 links move there (secure cookies need it).
  const host = request.headers.get("host");
  if (APP_URL?.protocol === "https:" && host && host !== APP_URL.host) {
    return NextResponse.redirect(new URL(pathname + request.nextUrl.search, APP_URL), 308);
  }
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  // Optimistic check only: real validation happens in requireUser() on the server.
  if (!getSessionCookie(request, directorOnly() ? {cookiePrefix:directorCookie} : undefined)) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") {
      const task = pathname === "/tasks" ? request.nextUrl.searchParams.get("task") : null;
      const assignment = task && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(task);
      url.searchParams.set("next", assignment ? `/tasks?task=${task}` : pathname);
    }
    return NextResponse.redirect(url);
  }
  // Lets server code know the page being rendered (2FA enforcement allows only the security page).
  const forwarded = new Headers(request.headers);
  forwarded.set("x-ryurik-path", pathname);
  return NextResponse.next({ request: { headers: forwarded } });
}

export const config = {
  matcher: [
    "/leader.webmanifest",
    "/director.webmanifest",
    // The recording endpoint checks its own origin/session and streams the body with a hard limit.
    "/((?!api/auth|api/director/transcript$|api/calendar/feed|_next/static|_next/image|favicon.ico|rurik-legal\\.webp$|rurik-voice\\.js$|sw.js|manifest.webmanifest|leader.webmanifest|director.webmanifest|icons/|robots.txt).*)",
  ],
};
