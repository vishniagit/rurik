"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole, requireUser } from "@/lib/auth/session";
import { getSetting, setSetting } from "@/lib/settings/store";

const itemSchema = z.object({ id: z.string().min(1).max(40), name: z.string().trim().min(1, "Название").max(80), subject: z.string().max(300), body: z.string().max(20000) });

export async function listTemplates() {
  await requireUser();
  return (await getSetting("templates")).value.items;
}

export async function saveTemplates(items: unknown) {
  const me = await requireRole("admin");
  const parsed = z.array(itemSchema).max(100).safeParse(items);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте шаблоны" };
  await setSetting("templates", { items: parsed.data }, {}, me.id);
  revalidatePath("/settings/templates");
  return { ok: true, message: "Шаблоны сохранены" };
}
