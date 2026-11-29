"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { setLossReason } from "@/server/crm-actions";

/** Shown on a lost deal: why it was lost. */
export function LossReason({ dealId, current, reasons }: { dealId: string; current: string | null; reasons: string[] }) {
  const router = useRouter();
  const [other, setOther] = useState("");
  const [pending, start] = useTransition();
  const save = (r: string) => start(async () => { const res = await setLossReason(dealId, r); (res.ok ? toast.success : toast.error)(res.message ?? res.error ?? ""); router.refresh(); });
  return (
    <Card className="gap-3" data-testid="loss-reason">
      <CardHeader><CardTitle className="text-sm">Причина отказа{current ? `: ${current}` : " не указана"}</CardTitle></CardHeader>
      <CardContent className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          {reasons.map((r) => <Button key={r} size="sm" variant={current === r ? "default" : "outline"} disabled={pending} onClick={() => save(r)}>{r}</Button>)}
        </div>
        <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (other.trim()) { save(other); setOther(""); } }}>
          <Input value={other} onChange={(e) => setOther(e.target.value)} placeholder="Другая причина" aria-label="Другая причина отказа" />
          <Button type="submit" size="sm" variant="ghost" disabled={pending}>Сохранить</Button>
        </form>
      </CardContent>
    </Card>
  );
}
