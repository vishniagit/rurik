"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

export function ForbiddenNotice() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (params.get("forbidden") === "1") {
      toast.error("Нет доступа к этому разделу");
      router.replace(pathname);
    }
    if (params.get("readonly") === "1") {
      toast.error("У вас роль «Наблюдатель» — изменения недоступны");
      router.replace(pathname);
    }
  }, [params, pathname, router]);
  return null;
}
