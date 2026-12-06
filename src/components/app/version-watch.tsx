"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";

/**
 * After a deploy, a page opened earlier still runs the old code: its buttons call server actions the new build no
 * longer has. The page notices the new build (every minute, when the tab comes back, or when an action was not
 * understood) and offers a reload instead of failing on the next click.
 */
export function VersionWatch({ build }: { build: string }) {
  const shown = useRef(false);
  useEffect(() => {
    if (build === "dev") return;
    const check = async () => {
      if (shown.current || document.visibilityState !== "visible") return;
      const r = await fetch("/api/version", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (!r?.build || r.build === build || shown.current) return;
      shown.current = true;
      toast("Рюрик обновился", {
        description: "Обновите страницу, чтобы всё работало как надо. Несохранённый текст в формах пропадёт.",
        duration: Infinity,
        action: { label: "Обновить", onClick: () => window.location.reload() },
      });
    };
    void check();
    const t = setInterval(check, 60_000);
    const onVisible = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("ryurik:check-version", onVisible);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("ryurik:check-version", onVisible);
    };
  }, [build]);
  return null;
}
