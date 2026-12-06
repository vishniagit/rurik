"use client";

import { useLayoutEffect, useRef } from "react";

const rub = new Intl.NumberFormat("ru-RU", { style: "currency", currency: "RUB", maximumFractionDigits: 0 });
const int = new Intl.NumberFormat("ru-RU");

/**
 * A number that counts up when the page opens (~0.6 s, ease-out). React renders the final value (server and client
 * alike); the count only rewrites the text before the first paint and ends on the same value, so nothing flickers.
 * People who asked for less motion get the number at once.
 */
export function CountUp({ value, money = false }: { value: number; money?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const fmt = (n: number) => (money ? rub.format(n) : int.format(n));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !value || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const f = (n: number) => (money ? rub.format(n) : int.format(n));
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 600);
      el.textContent = f(Math.round(value * (1 - Math.pow(1 - k, 3))));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    el.textContent = f(0);
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); el.textContent = f(value); };
  }, [value, money]);
  return <span ref={ref} className="tabular">{fmt(value)}</span>;
}
