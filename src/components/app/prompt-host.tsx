"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { useAsk } from "@/lib/ask-text";

/** Shows what askText() asks: a title, one text field, «Отмена» and the action. */
export function PromptHost() {
  const ask = useAsk();
  const id = useId();
  return (
    <Dialog open={!!ask} onOpenChange={(o) => { if (!o) ask?.resolve(null); }}>
      <DialogContent className="sm:max-w-md">
        {ask ? (
          <form className="grid gap-4" onSubmit={(e) => {
            e.preventDefault();
            const v = String(new FormData(e.currentTarget).get("text") ?? "").trim();
            if (v.length >= 3) ask.resolve(v);
          }}>
            <DialogHeader>
              <DialogTitle>{ask.title}</DialogTitle>
              {ask.sub ? <DialogDescription>{ask.sub}</DialogDescription> : null}
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor={id}>{ask.label}</FieldLabel>
              <Textarea id={id} name="text" required minLength={3} maxLength={2000} rows={3} autoFocus placeholder={ask.placeholder} />
              {ask.hint ? <FieldDescription>{ask.hint}</FieldDescription> : null}
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => ask.resolve(null)}>Отмена</Button>
              <Button type="submit">{ask.submit}</Button>
            </DialogFooter>
          </form>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
