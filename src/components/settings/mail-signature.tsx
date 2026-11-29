"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveMySignature } from "@/server/mail/extras";

export function MailSignatureForm({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  const [pending, start] = useTransition();
  return (
    <div className="grid gap-3">
      <Textarea aria-label="Моя подпись" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={"С уважением,\nАнна Петрова, консультант\n+7 900 000-00-00"} maxLength={2000} />
      <Button className="w-fit" disabled={pending} onClick={() => start(async () => { const r = await saveMySignature(text); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); })}>Сохранить подпись</Button>
    </div>
  );
}
