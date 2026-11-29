import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { articleCategories, getArticle } from "@/server/knowledge/queries";
import { RichText } from "../../assistant/rich-text";
import { ArticleActions } from "./actions-bar";

const isId = (id: string) => /^[0-9a-f-]{36}$/.test(id);

export async function generateMetadata({ params }: PageProps<"/knowledge/[id]">): Promise<Metadata> {
  await requireUser();
  const { id } = await params;
  return { title: (isId(id) ? (await getArticle(id))?.title : null) ?? "Статья" };
}

export default async function ArticlePage({ params }: PageProps<"/knowledge/[id]">) {
  const me = await requireUser();
  const { id } = await params;
  const a = isId(id) ? await getArticle(id) : null;
  if (!a) notFound();
  return (
    <article className="mx-auto grid w-full max-w-3xl gap-4">
      <Link href="/knowledge" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />База знаний</Link>
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1>
        <p className="text-sm text-muted-foreground">{[a.category, `изменена ${formatDateTime(a.updatedAt.toISOString())}`, a.authorName].filter(Boolean).join(" · ")}</p>
      </header>
      <ArticleActions
        article={{ id: a.id, title: a.title, category: a.category, body: a.body, pinned: a.pinned }}
        categories={await articleCategories()}
        canEdit={me.role !== "observer"}
        canDelete={me.role === "admin" || (me.role !== "observer" && a.createdBy === me.id)}
      />
      <div className="rounded-2xl border bg-card p-5"><RichText text={a.body} /></div>
    </article>
  );
}
