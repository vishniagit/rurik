"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { RefreshCw, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { syncCaldavNow } from "@/server/calendar/caldav-actions";
import { dayBrief } from "@/server/magic";

export function SyncStatus({ last, error }: { last: string; error: string | null }) {
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <div className="dm-inlinebar dm-sync">
      <span>{error || (last ? `Синхронизация · ${last}` : "Ожидается синхронизация")}</span>
      <button
        className="dm-voice"
        disabled={busy}
        onClick={() =>
          start(async () => {
            try {
              const r = await syncCaldavNow();
              if (r.ok) toast.success(r.message);
              else toast.error(r.error);
              router.refresh();
            } catch {
              toast.error("Не удалось обновить календарь");
            }
          })
        }
      >
        <RefreshCw size={15} className={busy ? "animate-spin" : ""} />
        Обновить
      </button>
    </div>
  );
}

export function Brief() {
  const [busy, start] = useTransition();
  const [report, setReport] = useState<{ answer: string; chatId?: string }>();
  return (
    <div className="dm-brief">
      <div className="dm-inlinebar">
        <button
          className="dm-voice"
          disabled={busy}
          onClick={() =>
            start(async () => {
              try {
                setReport(await dayBrief());
              } catch {
                toast.error("Не удалось получить сводку");
              }
            })
          }
        >
          <Sparkles size={16} />
          {busy ? "Собираю сводку…" : "ИИ-сводка дня"}
        </button>
        <Link href={report?.chatId ? `/assistant?chat=${report.chatId}` : "/assistant"}>
          {report?.chatId ? "Продолжить диалог" : "Помощник"}
        </Link>
      </div>
      {report ? <p role="status">{report.answer}</p> : null}
    </div>
  );
}
