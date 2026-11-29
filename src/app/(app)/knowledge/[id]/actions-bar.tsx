"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ArticleButton, type ArticleValue } from "@/components/knowledge/article-dialog";
import { deleteArticle } from "@/server/knowledge/actions";

/** The clipboard API is missing over plain http (the VPN address), so say so instead of failing silently. */
async function copy(text: string) {
  if (!navigator.clipboard) return toast.error("Копирование доступно только по https — выделите текст вручную");
  await navigator.clipboard.writeText(text).then(() => toast.success("Текст скопирован"), () => toast.error("Не удалось скопировать — выделите текст вручную"));
}

export function ArticleActions({ article, categories, canEdit, canDelete }: { article: ArticleValue; categories: string[]; canEdit: boolean; canDelete: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => void copy(article.body)}><Copy />Скопировать текст</Button>
      {canEdit ? <ArticleButton key={article.title + article.body} article={article} categories={categories} /> : null}
      {canDelete ? (
        <Button variant="ghost" size="sm" disabled={pending} onClick={() => { if (confirm("Удалить статью?")) start(async () => { const r = await deleteArticle(article.id); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); if (r.ok) router.push("/knowledge"); }); }}><Trash2 />Удалить</Button>
      ) : null}
    </div>
  );
}
