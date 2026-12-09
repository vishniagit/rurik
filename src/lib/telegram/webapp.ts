/**
 * Telegram Mini App bridge for the browser — without Telegram's script (nothing is loaded from outside).
 * Telegram opens the app with launch parameters in the URL hash (#tgWebAppData=…&tgWebAppThemeParams=…) and talks
 * through window.TelegramWebviewProxy (out) and window.Telegram.WebView.receiveEvent (in) — in the phone and desktop
 * apps. Telegram Web (an iframe on web.telegram.org) is not supported: the session cookie is third-party there.
 */
type Launch = { initData: string; platform: string; dark: boolean | null };
type TgWindow = Window & {
  TelegramWebviewProxy?: { postEvent: (type: string, data: string) => void };
  Telegram?: { WebView?: { receiveEvent: (type: string, data: unknown) => void } };
};

const KEY = "ry.tg";
const listeners = new Map<string, Set<(data: unknown) => void>>();

function luminance(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
}

/** Launch data of this tab: from the hash on the first page, then from sessionStorage (the hash is gone after navigation). */
export function telegramLaunch(): Launch | null {
  if (typeof window === "undefined") return null;
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const initData = hash.get("tgWebAppData");
  if (initData) {
    let dark: boolean | null = null;
    try {
      const theme = JSON.parse(hash.get("tgWebAppThemeParams") ?? "null") as { bg_color?: string } | null;
      if (theme?.bg_color) dark = luminance(theme.bg_color) < 0.4;
    } catch { /* no theme */ }
    const launch = { initData, platform: hash.get("tgWebAppPlatform") ?? "", dark };
    try { sessionStorage.setItem(KEY, JSON.stringify(launch)); } catch { /* private mode */ }
    return launch;
  }
  try { return JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Launch | null; } catch { return null; }
}

/** Inside a Telegram app (not just with launch data in the address)? */
export const inTelegram = () => typeof window !== "undefined" && !!(window as TgWindow).TelegramWebviewProxy;

export function tgPost(type: string, data: object = {}) {
  try { (window as TgWindow).TelegramWebviewProxy?.postEvent(type, JSON.stringify(data)); } catch { /* not in Telegram */ }
}

export function tgOn(type: string, fn: (data: unknown) => void) {
  const w = window as TgWindow;
  w.Telegram ??= {};
  w.Telegram.WebView ??= { receiveEvent: (t, d) => listeners.get(t)?.forEach((f) => f(d)) };
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type)!.add(fn);
  return () => { listeners.get(type)?.delete(fn); };
}

/** A short vibration in Telegram (no-op elsewhere). */
export function tgHaptic(kind: "success" | "light" = "light") {
  if (!inTelegram()) return;
  tgPost("web_app_trigger_haptic_feedback", kind === "success" ? { type: "notification", notification_type: "success" } : { type: "impact", impact_style: "light" });
}

/** After a refused sign-in the stale launch data must not be tried again on the password form. */
export function forgetTelegramLaunch() {
  try { sessionStorage.removeItem(KEY); } catch { /* private mode */ }
}
