"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { AlarmClock, Tag, BellRing, CheckCircle2, CircleDot, PenLine, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDateTime } from "@/lib/format";
import { labelChip, labelDot, snoozePresets, type MailLabel } from "@/lib/mail/labels";
import { cn } from "@/lib/utils";
import { snoozeThread, toggleThreadLabel } from "@/server/mail/extras";
import { cancelFollowup, replyHeartbeat, setFollowup, setThreadAssignee, setThreadStatus } from "@/server/mail/actions";

/** Shared-mailbox bar: who handles the thread, open/closed, «напомнить, если не ответят», and who is replying right now. */
export function ThreadWorkflow({ threadId, status, assigneeId, users, followupDue, composing, labels, threadLabels, snoozedUntil }: {
  labels: MailLabel[]; threadLabels: string[]; snoozedUntil: string | null; threadId: string; status: "open" | "closed"; assigneeId: string | null; users: { id: string; name: string }[]; followupDue: string | null; composing: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [others, setOthers] = useState<string[]>([]);
  const run = (fn: () => Promise<{ ok: boolean; message?: string; error?: string }>) => start(async () => { const r = await fn(); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });

  useEffect(() => {
    let alive = true;
    const beat = () => replyHeartbeat(threadId, composing).then((r) => alive && setOthers(r.others)).catch(() => undefined);
    void beat();
    const t = setInterval(beat, 20_000);
    return () => {
      alive = false;
      clearInterval(t);
      if (composing) void replyHeartbeat(threadId, false);
    };
  }, [threadId, composing]);

  const assignee = users.find((u) => u.id === assigneeId);
  const [custom, setCustom] = useState("");
  const snooze = (at: string | null) => start(async () => {
    const r = await snoozeThread(threadId, at);
    (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? "");
    // A snoozed conversation leaves the list, so go back to it.
    if (r.ok && at) router.push("/mail"); else router.refresh();
  });
  return (
    <div className="grid gap-2">
      {others.length ? (
        <div role="status" className="flex items-center gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm" data-testid="replying-now">
          <PenLine className="size-4" aria-hidden />{others.join(", ")} {others.length > 1 ? "сейчас пишут" : "сейчас пишет"} ответ в этой переписке
        </div>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" disabled={pending} aria-label={`Ответственный: ${assignee?.name ?? "не назначен"}`}>
              <UserRound />{assignee?.name ?? "Ответственный"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuLabel>Кто отвечает</DropdownMenuLabel>
            <DropdownMenuRadioGroup value={assigneeId ?? ""} onValueChange={(v) => run(() => setThreadAssignee(threadId, v || null))}>
              <DropdownMenuRadioItem value="">Не назначен</DropdownMenuRadioItem>
              {users.map((u) => <DropdownMenuRadioItem key={u.id} value={u.id}>{u.name}</DropdownMenuRadioItem>)}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        {status === "open" ? (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => setThreadStatus(threadId, "closed"))}><CheckCircle2 />Закрыть</Button>
        ) : (
          <Button variant="outline" size="sm" disabled={pending} onClick={() => run(() => setThreadStatus(threadId, "open"))}><CircleDot />Закрыта — открыть</Button>
        )}
        {snoozedUntil ? (
          <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" data-testid="snoozed">
            <AlarmClock className="size-3.5" aria-hidden />Отложена до {formatDateTime(snoozedUntil)}
            <Button variant="ghost" size="icon-xs" aria-label="Вернуть сейчас" onClick={() => snooze(null)}><X /></Button>
          </span>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" disabled={pending}><AlarmClock />Отложить</Button></DropdownMenuTrigger>
            <DropdownMenuContent className="w-64">
              {snoozePresets().map((p) => <DropdownMenuItem key={p.label} onSelect={() => snooze(p.at.toISOString())}>{p.label}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <div className="grid gap-1.5 p-1.5" onKeyDown={(e) => e.stopPropagation()}>
                <label htmlFor={`snooze-${threadId}`} className="text-xs text-muted-foreground">Своё время (по Москве)</label>
                <input id={`snooze-${threadId}`} type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} className="h-8 rounded-md border bg-transparent px-2 text-sm dark:bg-input/30" />
                <DropdownMenuItem disabled={!custom} onSelect={() => snooze(new Date(`${custom}:00+03:00`).toISOString())}>Отложить до этого времени</DropdownMenuItem>
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {labels.length ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" disabled={pending}><Tag />Метки</Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              {labels.map((l) => (
                <DropdownMenuCheckboxItem key={l.id} checked={threadLabels.includes(l.id)} onCheckedChange={(on) => run(() => toggleThreadLabel(threadId, l.id, on === true))}>
                  <span className={cn("size-2 rounded-full", labelDot(l.color))} aria-hidden />{l.name}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        {labels.filter((l) => threadLabels.includes(l.id)).map((l) => <span key={l.id} className={cn("rounded-md px-1.5 py-0.5 text-xs", labelChip(l.color))} data-testid="thread-label">{l.name}</span>)}
        {followupDue ? (
          <span className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs" data-testid="followup">
            <BellRing className="size-3.5" aria-hidden />Жду ответа до {formatDateTime(followupDue)}
            <Button variant="ghost" size="icon-xs" aria-label="Снять напоминание" onClick={() => run(() => cancelFollowup(threadId))}><X /></Button>
          </span>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="ghost" size="sm" disabled={pending}><BellRing />Напомнить, если не ответят</Button></DropdownMenuTrigger>
            <DropdownMenuContent>
              {[1, 2, 3, 5, 7, 14].map((d) => <DropdownMenuItem key={d} onSelect={() => run(() => setFollowup(threadId, d))}>Через {d} {d === 1 ? "день" : d < 5 ? "дня" : "дней"}</DropdownMenuItem>)}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Если клиент ответит раньше — напоминание снимется само</DropdownMenuLabel>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  );
}
