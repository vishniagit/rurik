"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setLaunchChecklistHidden } from "@/server/onboarding-actions";

export function ShowLaunchChecklist() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => start(async () => {
      await setLaunchChecklistHidden(false);
      toast.success("«Запуск системы» снова на Сводке");
      router.push("/dashboard");
    })}>Показать «Запуск системы» на Сводке</Button>
  );
}
