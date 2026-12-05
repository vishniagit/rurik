"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth/session";
import { audit } from "@/server/activity";
import { removeDemo, seedDemo } from "./demo";
import { seedStarter } from "./starter";

export async function addStarterContent() {
  const me = await requireRole("admin");
  const r = await seedStarter(me.id);
  await audit(me.id, "content.starter", undefined, undefined, r);
  revalidatePath("/", "layout");
  return r;
}

export async function addDemoData() {
  const me = await requireRole("admin");
  await seedStarter(me.id); // demo consultations use the starter consultation types
  const r = await seedDemo(me.id);
  await audit(me.id, "content.demo.add", undefined, undefined, r);
  revalidatePath("/", "layout");
  return r;
}

export async function deleteDemoData() {
  const me = await requireRole("admin");
  const r = await removeDemo(me.id);
  await audit(me.id, "content.demo.remove", undefined, undefined, r);
  revalidatePath("/", "layout");
  return r;
}
