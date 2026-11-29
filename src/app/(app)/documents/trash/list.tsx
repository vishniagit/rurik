"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { formatSize } from "@/components/documents/doc-icon";
import { formatDateTime } from "@/lib/format";
import { purgeFromTrash, restoreDocument } from "@/server/documents/actions";

export function TrashList({ rows, isAdmin, canEdit }: { rows: { id: string; title: string; size: number; deletedAt: string; clientName: string | null }[]; isAdmin: boolean; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  if (!rows.length) return <p className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">Корзина пуста</p>;
  return (
    <div className="grid gap-2">
      {isAdmin ? <Button variant="outline" className="w-fit" disabled={pending} onClick={() => { if (confirm("Удалить всё из корзины окончательно?")) run(() => purgeFromTrash(null)); }}><Trash2 />Очистить корзину</Button> : null}
      {rows.map((r) => (
        <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-3" data-testid="trash-row">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-medium">{r.title}</div>
            <div className="text-xs text-muted-foreground">{[formatSize(r.size), r.clientName, `удалён ${formatDateTime(r.deletedAt)}`].filter(Boolean).join(" · ")}</div>
          </div>
          {canEdit ? <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => restoreDocument(r.id))}><RotateCcw />Восстановить</Button> : null}
          {isAdmin ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => { if (confirm(`Удалить «${r.title}» окончательно?`)) run(() => purgeFromTrash(r.id)); }}><Trash2 />Навсегда</Button> : null}
        </div>
      ))}
    </div>
  );
}
