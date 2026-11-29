"use client";

import { useSyncExternalStore } from "react";
import { WifiOff } from "lucide-react";

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

/** Shown when the device is offline: the page may be a saved copy and changes won't be saved. */
export function OfflineBanner() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
  if (online) return null;
  return (
    <div role="status" className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-warning px-3 py-1.5 text-sm font-medium text-[color-mix(in_oklch,var(--warning),black_75%)]">
      <WifiOff className="size-4" aria-hidden />Нет сети — показана сохранённая копия, изменения сейчас не сохранятся
    </div>
  );
}
