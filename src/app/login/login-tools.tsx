"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";

export function LoginTheme() {
  const { resolvedTheme, setTheme } = useTheme();
  return (
    <button className="ry-login-theme" type="button" aria-label="Переключить тему" title="Переключить тему"
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}>
      <Moon aria-hidden="true" /><Sun aria-hidden="true" />
    </button>
  );
}
