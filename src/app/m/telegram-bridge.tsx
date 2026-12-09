"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect } from "react";
import { useTheme } from "next-themes";
import { inTelegram, telegramLaunch, tgOn, tgPost } from "@/lib/telegram/webapp";

const TABS = new Set(["/m", "/m/tasks", "/m/calendar", "/m/clients"]);

/**
 * Inside Telegram: tell it the app is ready, take the full height, match its light/dark theme and colours,
 * and show Telegram's own «Назад» on inner screens (a client card). Outside Telegram it does nothing.
 */
export function TelegramBridge() {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  useEffect(() => {
    if (!inTelegram()) return;
    tgPost("web_app_ready");
    tgPost("web_app_expand");
    // Scrolling a long list must not pull the app down and close it.
    tgPost("web_app_setup_swipe_behavior", { allow_vertical_swipe: false });
    const dark = telegramLaunch()?.dark;
    if (dark !== null && dark !== undefined) setTheme(dark ? "dark" : "light");
    const offTheme = tgOn("theme_changed", (d) => {
      const bg = (d as { theme_params?: { bg_color?: string } } | null)?.theme_params?.bg_color;
      if (bg) setTheme(parseInt(bg.slice(1, 3), 16) < 100 ? "dark" : "light");
    });
    const offBack = tgOn("back_button_pressed", () => router.back());
    return () => { offTheme(); offBack(); };
  }, [router, setTheme]);

  useEffect(() => {
    if (!inTelegram()) return;
    tgPost("web_app_setup_back_button", { is_visible: !TABS.has(pathname) });
  }, [pathname]);

  useEffect(() => {
    if (!inTelegram()) return;
    const el = document.querySelector(".dm-app");
    const color = el ? getComputedStyle(el).getPropertyValue("--dm-canvas").trim() : "";
    if (/^#[0-9a-f]{6}$/i.test(color)) {
      tgPost("web_app_set_header_color", { color });
      tgPost("web_app_set_background_color", { color });
      tgPost("web_app_set_bottom_bar_color", { color });
    }
  }, [resolvedTheme]);

  return null;
}
