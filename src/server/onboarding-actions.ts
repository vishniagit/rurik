"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { setSetting } from "@/lib/settings/store";

/** Hide or bring back «Запуск системы» on «Сводка» (admins). */
export async function setLaunchChecklistHidden(hidden: boolean) {
  const me = await requireRole("admin");
  await setSetting("onboarding", { dismissed: hidden }, {}, me.id);
  revalidatePath("/dashboard");
  return { ok: true };
}
