"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth/session";
import { isAllowed, parseEntry } from "@/lib/network-access.mjs";
import { setSetting } from "@/lib/settings/store";
import { audit } from "@/server/activity";

const schema = z.object({ mode: z.enum(["any", "local", "list"]), allow: z.string().max(5000) });

export async function saveNetworkAccess(input: unknown): Promise<{ ok: boolean; error?: string; message?: string }> {
  const me = await requireRole("admin");
  const p = schema.safeParse(input);
  if (!p.success) return { ok: false, error: "Проверьте настройки" };
  const allow = p.data.allow.split(/[\s,;]+/).filter(Boolean);
  const bad = allow.find((x) => !parseEntry(x));
  if (bad) return { ok: false, error: `Не похоже на адрес или сеть: ${bad.slice(0, 60)}` };
  if (p.data.mode === "list" && !allow.length) return { ok: false, error: "Укажите хотя бы один адрес или сеть" };
  // set by server.mjs from the connection itself
  const mine = (await headers()).get("x-forwarded-for") ?? "";
  if (!isAllowed(mine, { mode: p.data.mode, allow })) return { ok: false, error: `С этим правилом вы сами потеряете доступ: сейчас вы заходите с адреса ${mine}` };
  await setSetting("network", { mode: p.data.mode, allow }, {}, me.id);
  await audit(me.id, "settings.network", "app_setting", "network", { mode: p.data.mode, allow });
  revalidatePath("/settings/network");
  return { ok: true, message: "Сохранено. Правило действует через несколько секунд." };
}
