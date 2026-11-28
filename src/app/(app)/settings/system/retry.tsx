"use client";

import { useTransition } from "react";
import { RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { retryFailedJobs } from "@/server/system/actions";

export function RetryFailed() {
  const [pending, start] = useTransition();
  return <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => { const r = await retryFailedJobs(); toast.success(r.message ?? ""); })}><RotateCcw />Повторить</Button>;
}
