import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen, Pin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ArticleButton } from "@/components/knowledge/article-dialog";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { articleCategories, listArticles } from "@/server/knowledge/queries";

export const metadata: Metadata = { title: "База знаний" };

/** Card preview: the article without markdown marks (links keep their text, list markers and bold go). */
function plainText(body: string) {
  return body
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^\s*([-•*]|\d+[.)])\s+/gm, "")
    .replace(/^#+\s*/gm, "")
    .replace(/\s*\n+\s*/g, " ");
}

export default async function KnowledgePage({ searchParams }: PageProps<"/knowledge">) {
  const me = await requireUser();
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const category = typeof sp.category === "string" ? sp.category : "";
  const [articles, categories] = await Promise.all([listArticles({ q, category }), articleCategories()]);
  const href = (c: string) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(c ? { category: c } : {}) });
    return `/knowledge${p.size ? `?${p}` : ""}`;
  };
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">База знаний</h1>
        <div className="ml-auto">{me.role !== "observer" ? <ArticleButton categories={categories} /> : null}</div>
      </div>
      <form className="flex max-w-xl gap-2" role="search">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input name="q" defaultValue={q} placeholder="Поиск по статьям" aria-label="Поиск по статьям" className="pl-8" />
        </div>
        {category ? <input type="hidden" name="category" value={category} /> : null}
        <Button type="submit" variant="outline">Найти</Button>
      </form>
      {categories.length ? (
        <nav aria-label="Разделы базы знаний" className="flex flex-wrap gap-1">
          {["", ...categories].map((c) => (
            <Link key={c} href={href(c)} aria-current={category === c ? "page" : undefined}
              className={cn("rounded-md px-2.5 py-1 text-sm", category === c ? "bg-accent font-medium text-accent-foreground" : "text-muted-foreground hover:bg-muted")}>{c || "Все"}</Link>
          ))}
        </nav>
      ) : null}
      {articles.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">
          <BookOpen className="size-10 opacity-40" />
          {q || category ? "Ничего не найдено" : "Пока пусто. Добавьте частые ответы клиентам, памятки и порядок работы — их можно вставлять в письма."}
        </div>
      ) : (
        <ul className="grid gap-2 md:grid-cols-2">
          {articles.map((a) => (
            <li key={a.id}>
              <Link href={`/knowledge/${a.id}`} className="ry-lift grid h-full content-start gap-1 rounded-2xl border bg-card p-4 transition-colors hover:bg-muted/50" data-testid="article">
                <div className="flex items-center gap-2">
                  {a.pinned ? <Pin className="size-3.5 shrink-0" aria-label="Закреплена" /> : null}
                  <span className="min-w-0 flex-1 truncate font-medium">{a.title}</span>
                  {a.category ? <span className="shrink-0 rounded-md bg-accent px-1.5 text-xs text-accent-foreground">{a.category}</span> : null}
                </div>
                <p className="line-clamp-2 text-sm text-muted-foreground">{plainText(a.body)}</p>
                <span className="text-xs text-muted-foreground">{formatDateTime(a.updatedAt.toISOString())}{a.authorName ? ` · ${a.authorName}` : ""}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
