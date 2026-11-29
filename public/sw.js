/* Рюрик service worker: caches the app shell and static assets, serves /offline when the network is down.
   Recently opened key pages (сводка, задачи, календарь, карточки клиентов и сделок) are kept for offline reading;
   API, server actions and RSC payloads are never cached. The page cache is wiped on sign-out. Bump VERSION to invalidate. */
const VERSION = "v3";
const STATIC_CACHE = `ryurik-static-${VERSION}`;
const PAGES_CACHE = "ryurik-pages";
const PAGES_MAX = 40;
const PAGES_MAX_AGE = 7 * 86_400_000;
const OFFLINE_PAGES = [/^\/dashboard$/, /^\/tasks$/, /^\/calendar$/, /^\/clients\/[0-9a-f-]{36}$/, /^\/deals\/[0-9a-f-]{36}$/, /^\/billing$/, /^\/billing\/[0-9a-f-]{36}$/];

async function rememberPage(request, response) {
  const cache = await caches.open(PAGES_CACHE);
  const headers = new Headers(response.headers);
  headers.set("x-ryurik-cached-at", String(Date.now()));
  await cache.put(request, new Response(await response.blob(), { status: response.status, statusText: response.statusText, headers }));
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - PAGES_MAX))) await cache.delete(k);
}

self.addEventListener("message", (event) => {
  if (event.data === "ryurik:signout") event.waitUntil(caches.delete(PAGES_CACHE));
});
const PRECACHE = ["/offline", "/icons/icon.svg", "/icons/icon-192.png", "/manifest.webmanifest"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(STATIC_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== PAGES_CACHE && !k.endsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  // Immutable build assets and icons: cache first.
  if (url.pathname.startsWith("/_next/static/") || url.pathname.startsWith("/icons/") || url.pathname.startsWith("/fonts/")) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  // Full page navigations: network first. Key pages are remembered for offline reading; otherwise fall back to /offline.
  if (request.mode === "navigate") {
    const keep = OFFLINE_PAGES.some((re) => re.test(url.pathname)) && !url.search;
    event.respondWith(
      fetch(request)
        .then((res) => {
          // Signed out, session revoked or expired: saved copies of the previous session's pages go away.
          if (res.redirected && new URL(res.url).pathname === "/login") event.waitUntil(caches.delete(PAGES_CACHE));
          else if (keep && res.ok && res.type === "basic" && !res.redirected) event.waitUntil(rememberPage(request, res.clone()));
          return res;
        })
        .catch(async () => {
          const saved = keep ? await caches.match(request, { cacheName: PAGES_CACHE }) : undefined;
          const fresh = saved && Date.now() - Number(saved.headers.get("x-ryurik-cached-at") || 0) < PAGES_MAX_AGE;
          return (fresh && saved) || (await caches.match("/offline", { cacheName: STATIC_CACHE })) || Response.error();
        }),
    );
  }
});

// Web Push — handlers ready; sending is implemented in P7.
self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "Рюрик", {
      body: data.body || "",
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/inbox" },
      tag: data.tag,
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = event.notification.data?.url || "/inbox";
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const existing = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (existing) return existing.navigate(target).then((w) => w?.focus());
      return self.clients.openWindow(target);
    }),
  );
});
