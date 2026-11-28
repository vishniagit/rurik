"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { CrmResult } from "@/server/crm-actions";

/** Dialog with a form that submits to a server action, shows field errors and keeps values on failure. */
export function FormDialog<T>({
  open, onOpenChange, title, description, submitLabel = "Сохранить", onSubmit, onDone, children, wide,
}: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; submitLabel?: string;
  onSubmit: (form: FormData) => Promise<CrmResult<T>>; onDone?: (r: CrmResult<T>) => void;
  children: (errors: Record<string, string>) => React.ReactNode; wide?: boolean;
}) {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, start] = useTransition();
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) setErrors({}); onOpenChange(o); }}>
      <DialogContent className={wide ? "max-h-[92dvh] overflow-y-auto sm:max-w-2xl" : "max-h-[92dvh] overflow-y-auto sm:max-w-lg"}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description ? <DialogDescription>{description}</DialogDescription> : <DialogDescription className="sr-only">{title}</DialogDescription>}
        </DialogHeader>
        <form
          id="crm-form"
          onSubmit={(e) => {
            e.preventDefault();
            const fd = new FormData(e.currentTarget);
            start(async () => {
              const r = await onSubmit(fd);
              if (!r.ok) {
                setErrors(r.fieldErrors ?? {});
                if (r.error) toast.error(r.error);
                return;
              }
              setErrors({});
              if (r.message) toast.success(r.message);
              onOpenChange(false);
              onDone?.(r);
            });
          }}
        >
          {children(errors)}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Отмена</Button>
          <Button type="submit" form="crm-form" disabled={pending}>{pending ? <Loader2 className="animate-spin" /> : null}{submitLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
