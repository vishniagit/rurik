"use client";

import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";

/** Bottom sheet: slides up over a scrim; Esc, the scrim or ✕ close it; focus moves in and back out. */
export function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = overflow; before?.focus?.(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="dm-sheet-layer" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="dm-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="dm-sheet-handle" aria-hidden><span /></div>
        <div className="dm-sheet-head">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="dm-sheet-close" onClick={onClose} aria-label="Закрыть"><X className="size-5" /></button>
        </div>
        <div className="dm-sheet-body">{children}</div>
      </div>
    </div>
  );
}
