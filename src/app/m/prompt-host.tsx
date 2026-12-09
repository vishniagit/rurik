"use client";

import { useCallback, useId } from "react";
import { useAsk } from "@/lib/ask-text";
import { Sheet } from "./sheet";

/** askText() in the leader app: the same question as a bottom sheet. */
export function MPromptHost() {
  const ask = useAsk();
  const id = useId();
  const cancel = useCallback(() => ask?.resolve(null), [ask]);
  return (
    <Sheet open={!!ask} title={ask?.title ?? ""} onClose={cancel}>
      {ask ? (
        <form className="grid gap-3.5" onSubmit={(e) => {
          e.preventDefault();
          const v = String(new FormData(e.currentTarget).get("text") ?? "").trim();
          if (v.length >= 3) ask.resolve(v);
        }}>
          {ask.sub ? <p className="dm-hint" style={{ margin: 0 }}>{ask.sub}</p> : null}
          <label className="dm-field" htmlFor={id}><span>{ask.label}</span></label>
          <textarea id={id} name="text" className="dm-input" required minLength={3} maxLength={2000} rows={3} autoFocus placeholder={ask.placeholder} />
          {ask.hint ? <p className="dm-hint" style={{ margin: 0 }}>{ask.hint}</p> : null}
          <button type="submit" className="dm-button" data-primary>{ask.submit}</button>
          <button type="button" className="dm-button" onClick={cancel}>Отмена</button>
        </form>
      ) : null}
    </Sheet>
  );
}
