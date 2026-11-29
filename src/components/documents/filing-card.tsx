"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Check, Search, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { answerSuggestion, findDocumentClient } from "@/server/documents/actions";

/** What the system understood about a file: digest, why it is filed under this client, or whom it suggests. */
export function FilingCard({ docId, summary, linkedBy, linkReason, suggestedName, hasClient, canEdit }: {
  docId: string; summary: string | null; linkedBy: string | null; linkReason: string | null; suggestedName: string | null; hasClient: boolean; canEdit: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
  if (!summary && !suggestedName && !linkedBy && (hasClient || !canEdit)) return null;
  return (
    <Card data-testid="filing">
      <CardHeader><CardTitle className="text-sm">Сводка и клиент</CardTitle></CardHeader>
      <CardContent className="grid gap-2 text-sm">
        {summary ? <p>{summary}</p> : null}
        {linkedBy ? <p className="text-xs text-muted-foreground">Клиент определён автоматически{linkedBy === "ai" ? " (Claude)" : ""}: {linkReason}</p> : null}
        {!hasClient && suggestedName ? (
          <>
            <p>Похоже на «{suggestedName}»{linkReason ? <span className="text-muted-foreground"> — {linkReason}</span> : null}</p>
            {canEdit ? (
              <div className="flex gap-2">
                <Button size="sm" disabled={pending} onClick={() => run(() => answerSuggestion(docId, true))}><Check />Привязать</Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => answerSuggestion(docId, false))}><X />Нет</Button>
              </div>
            ) : null}
          </>
        ) : null}
        {!hasClient && !suggestedName && canEdit ? <Button size="sm" variant="outline" className="w-fit" disabled={pending} onClick={() => run(() => findDocumentClient(docId))}><Search />Найти клиента</Button> : null}
      </CardContent>
    </Card>
  );
}
