"use client";

import { useEffect, useState } from "react";
import { BookOpen } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { findArticles } from "@/server/knowledge/actions";

/** «База знаний» in the letter form: pick an article and its text goes into the letter. */
export function InsertArticle({ onPick }: { onPick: (body: string) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ id: string; title: string; body: string }[] | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(() => void findArticles(q).then((r) => { if (alive) setItems(r); }), 200);
    return () => { alive = false; clearTimeout(t); };
  }, [open, q]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild><Button type="button" variant="ghost" size="sm"><BookOpen />База знаний</Button></PopoverTrigger>
      <PopoverContent className="w-72 p-2">
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Поиск статьи" aria-label="Поиск статьи" className="h-8" />
        <ul className="mt-2 max-h-60 overflow-y-auto">
          {items === null ? <li className="p-2 text-sm text-muted-foreground">Загрузка…</li> : items.length === 0 ? <li className="p-2 text-sm text-muted-foreground">Ничего не найдено</li> : items.map((a) => (
            <li key={a.id}>
              <button type="button" className="w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted" onClick={() => { onPick(a.body); setOpen(false); }}>{a.title}</button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
