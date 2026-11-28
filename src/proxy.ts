import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

const PUBLIC_PATHS = ["/login", "/offline"];

const APP_URL = process.env.APP_URL ? new URL(process.env.APP_URL) : null;

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Once Рюрик runs on its HTTPS domain, old http://10.77.0.14:3000 links move there (secure cookies need it).
  const host = request.headers.get("host");
  if (APP_URL?.protocol === "https:" && host && host !== APP_URL.host) {
    return NextResponse.redirect(new URL(pathname + request.nextUrl.search, APP_URL), 308);
  }
  if (PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`))) {
    return NextResponse.next();
  }
  // Optimistic check only: real validation happens in requireUser() on the server.
  if (!getSessionCookie(request)) {
    const url = new URL("/login", request.url);
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/((?!api/auth|api/calendar/feed|_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|icons/|robots.txt).*)",
  ],
};
