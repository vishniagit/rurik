"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { knowledgeArticle } from "@/db/schema";
import { requireUser, requireWriter } from "@/lib/auth/session";
import { audit } from "@/server/activity";
import type { CrmResult } from "@/server/crm-actions";
import { listArticles } from "./queries";

const schema = z.object({
  title: z.string().trim().min(2, "Укажите название").max(200),
  category: z.string().trim().max(60),
  body: z.string().trim().min(1, "Напишите текст").max(50_000, "Слишком длинно"),
  pinned: z.boolean(),
});

export async function saveArticle(id: string | null, form: FormData): Promise<CrmResult<{ id: string }>> {
  const me = await requireWriter();
  const p = schema.safeParse({ title: form.get("title") ?? "", category: form.get("category") ?? "", body: form.get("body") ?? "", pinned: form.get("pinned") === "on" });
  if (!p.success) return { ok: false, fieldErrors: Object.fromEntries(p.error.issues.map((i) => [String(i.path[0]), i.message])) };
  if (id) {
    if (!z.uuid().safeParse(id).success) return { ok: false, error: "Статья не найдена" };
    const [row] = await db.update(knowledgeArticle).set({ ...p.data, updatedBy: me.id }).where(eq(knowledgeArticle.id, id)).returning({ id: knowledgeArticle.id });
    if (!row) return { ok: false, error: "Статья не найдена" };
  } else {
    const [row] = await db.insert(knowledgeArticle).values({ ...p.data, createdBy: me.id, updatedBy: me.id }).returning({ id: knowledgeArticle.id });
    id = row.id;
  }
  revalidatePath("/knowledge", "layout");
  return { ok: true, message: "Статья сохранена", data: { id } };
}

export async function deleteArticle(id: string): Promise<CrmResult> {
  const me = await requireWriter();
  if (!z.uuid().safeParse(id).success) return { ok: false, error: "Статья не найдена" };
  const [a] = await db.select({ title: knowledgeArticle.title, createdBy: knowledgeArticle.createdBy }).from(knowledgeArticle).where(eq(knowledgeArticle.id, id));
  if (!a) return { ok: false, error: "Статья не найдена" };
  if (me.role !== "admin" && a.createdBy !== me.id) return { ok: false, error: "Удалить статью может автор или администратор" };
  await db.delete(knowledgeArticle).where(eq(knowledgeArticle.id, id));
  await audit(me.id, "knowledge.delete", "knowledge_article", id, { title: a.title });
  revalidatePath("/knowledge", "layout");
  return { ok: true, message: "Статья удалена" };
}

/** For «База знаний» in the letter form. */
export async function findArticles(q: string) {
  await requireUser();
  return (await listArticles({ q: q.slice(0, 100) }, 8)).map((a) => ({ id: a.id, title: a.title, body: a.body }));
}
