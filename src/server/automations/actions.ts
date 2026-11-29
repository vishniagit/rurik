"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRule } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { PRESETS, ruleSchema } from "@/lib/automations";
import { audit } from "@/server/activity";

type R = { ok: boolean; error?: string; message?: string };
const PATH = "/settings/automations";

export async function saveRule(id: string | null, input: unknown): Promise<R> {
  const me = await requireRole("admin");
  const parsed = ruleSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Проверьте правило" };
  if (id) await db.update(automationRule).set(parsed.data).where(eq(automationRule.id, id));
  else await db.insert(automationRule).values({ ...parsed.data, createdBy: me.id });
  await audit(me.id, id ? "automation.update" : "automation.create", "automation_rule", id ?? undefined, { name: parsed.data.name });
  revalidatePath(PATH);
  return { ok: true, message: id ? "Правило сохранено" : "Правило создано" };
}

export async function toggleRule(id: string, enabled: boolean): Promise<R> {
  await requireRole("admin");
  await db.update(automationRule).set({ enabled }).where(eq(automationRule.id, id));
  revalidatePath(PATH);
  return { ok: true, message: enabled ? "Правило включено" : "Правило выключено" };
}

export async function deleteRule(id: string): Promise<R> {
  const me = await requireRole("admin");
  await db.delete(automationRule).where(eq(automationRule.id, id));
  await audit(me.id, "automation.delete", "automation_rule", id);
  revalidatePath(PATH);
  return { ok: true, message: "Правило удалено" };
}

export async function addPreset(key: string): Promise<R> {
  const me = await requireRole("admin");
  const p = PRESETS.find((x) => x.key === key);
  if (!p) return { ok: false, error: "Сценарий не найден" };
  await db.insert(automationRule).values({ ...p.rule, createdBy: me.id });
  revalidatePath(PATH);
  return { ok: true, message: `Добавлено: ${p.rule.name}` };
}

export async function runAutomationsNow(): Promise<R> {
  await requireRole("admin");
  const { automationsTick } = await import("./engine");
  const r = await automationsTick();
  revalidatePath(PATH);
  return { ok: true, message: `Проверено. Сработало правил: ${r.fired}` };
}
