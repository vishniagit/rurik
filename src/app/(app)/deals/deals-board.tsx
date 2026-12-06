"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCorners, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragOverEvent, type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy, arrayMove } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CalendarDays, Plus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StageDot } from "@/components/crm/badges";
import { DealFormDialog, type DealInitial } from "@/components/crm/deal-form";
import { formatMoney, plural } from "@/lib/crm/constants";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { moveDeal } from "@/server/crm-actions";
import { toast } from "sonner";

type Stage = { id: string; name: string; color: string; kind: "open" | "won" | "lost" };
type Deal = {
  id: string; title: string; amount: string | null; currency: string; stageId: string; position: number; expectedCloseDate: string | null;
  ownerId: string | null; ownerName: string | null; clientId: string; clientName: string; updatedAt: string; description: string | null;
};
type Opt = { id: string; name: string };

export function DealsBoard({ stages, deals, users, clients, owner }: { stages: Stage[]; deals: Deal[]; users: Opt[]; clients: Opt[]; owner: string }) {
  const router = useRouter();
  const [items, setItems] = useState(deals);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ deal?: DealInitial; stageId?: string } | null>(null);
  const [, start] = useTransition();
  const [prevDeals, setPrevDeals] = useState(deals);
  if (prevDeals !== deals) {
    setPrevDeals(deals);
    setItems(deals);
  }

  const byStage = useMemo(() => {
    const m = new Map<string, Deal[]>(stages.map((s) => [s.id, []]));
    for (const d of items) m.get(d.stageId)?.push(d);
    return m;
  }, [items, stages]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const stageOf = (id: string) => (stages.some((s) => s.id === id) ? id : items.find((d) => d.id === id)?.stageId);

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragOver = (e: DragOverEvent) => {
    const overId = e.over?.id ? String(e.over.id) : null;
    if (!overId) return;
    const from = stageOf(String(e.active.id));
    const to = stageOf(overId);
    if (!from || !to || from === to) return;
    setItems((prev) => prev.map((d) => (d.id === e.active.id ? { ...d, stageId: to } : d)));
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    const id = String(e.active.id);
    const overId = e.over?.id ? String(e.over.id) : null;
    if (!overId) return setItems(deals);
    const to = stageOf(overId)!;
    const column = items.filter((d) => d.stageId === to);
    const oldIndex = column.findIndex((d) => d.id === id);
    const overIndex = column.findIndex((d) => d.id === overId);
    const newIndex = overIndex === -1 ? column.length - 1 : overIndex;
    const reordered = arrayMove(column, oldIndex, newIndex);
    setItems((prev) => [...prev.filter((d) => d.stageId !== to), ...reordered]);
    // Where it was before the drag (server state), for «Вернуть».
    const before = deals.find((d) => d.id === id);
    const backIndex = before ? deals.filter((d) => d.stageId === before.stageId).sort((a, b) => a.position - b.position).findIndex((d) => d.id === id) : -1;
    start(async () => {
      const r = await moveDeal(id, to, newIndex);
      if (!r.ok) toast.error(r.error);
      else if (before && before.stageId !== to) {
        const stage = stages.find((s) => s.id === to)?.name ?? "";
        const undo = { label: "Вернуть", onClick: () => void (async () => {
          setItems((prev) => prev.map((d) => (d.id === id ? { ...d, stageId: before.stageId } : d)));
          const back = await moveDeal(id, before.stageId, Math.max(0, backIndex));
          if (back.ok) toast.success(`«${before.title}» возвращена`); else toast.error(back.error ?? "Не получилось вернуть");
          router.refresh();
        })() };
        if (r.message === "needReason") toast("Сделка проиграна", { description: "Укажите причину отказа", action: { label: "Указать", onClick: () => router.push(`/deals/${id}`) }, cancel: undo, duration: 12_000 });
        else toast.success(`«${before.title}» → ${stage}`, { action: undo, duration: 8000 });
      }
      router.refresh();
    });
  };

  const active = activeId ? items.find((d) => d.id === activeId) : null;
  const totalOpen = items.filter((d) => stages.find((s) => s.id === d.stageId)?.kind === "open");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-xl border bg-muted/40 p-1" role="radiogroup" aria-label="Чьи сделки">
          {[["all", "Все"], ["me", "Мои"]].map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={owner === v} onClick={() => router.replace(v === "all" ? "/deals" : "/deals?owner=me")}
              className={cn("rounded-lg px-3 py-1 text-sm", owner === v ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}>{l}</button>
          ))}
        </div>
        <span className="text-sm text-muted-foreground">
          В работе {totalOpen.length} {plural(totalOpen.length, "сделка", "сделки", "сделок")} на {formatMoney(totalOpen.reduce((s, d) => s + Number(d.amount ?? 0), 0))}
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="ghost" size="sm" asChild><Link href="/settings/pipeline"><Settings2 />Этапы</Link></Button>
          <Button onClick={() => setDialog({})}><Plus />Сделка</Button>
        </div>
      </div>

      <DndContext id="deals-board" sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragOver={onDragOver} onDragEnd={onDragEnd} onDragCancel={() => { setActiveId(null); setItems(deals); }}>
        <div className="flex flex-1 snap-x gap-3 overflow-x-auto pb-4">
          {stages.map((s) => {
            const col = byStage.get(s.id) ?? [];
            return (
              <Column key={s.id} stage={s} count={col.length} sum={col.reduce((a, d) => a + Number(d.amount ?? 0), 0)} onAdd={() => setDialog({ stageId: s.id })}>
                <SortableContext items={col.map((d) => d.id)} strategy={verticalListSortingStrategy}>
                  {col.map((d) => <DealCard key={d.id} d={d} onOpen={() => router.push(`/deals/${d.id}`)} />)}
                </SortableContext>
              </Column>
            );
          })}
        </div>
        <DragOverlay>{active ? <DealCardView d={active} dragging /> : null}</DragOverlay>
      </DndContext>

      <DealFormDialog open={!!dialog} onOpenChange={(o) => !o && setDialog(null)} initial={dialog?.deal ?? null} defaultStageId={dialog?.stageId}
        clients={clients} stages={stages} users={users} />
    </>
  );
}

function Column({ stage, count, sum, onAdd, children }: { stage: Stage; count: number; sum: number; onAdd: () => void; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  return (
    <section aria-label={stage.name} className={cn("flex max-h-[calc(100dvh-14rem)] min-h-64 w-72 shrink-0 snap-start flex-col rounded-2xl border bg-muted/30 transition-colors", isOver && "border-primary/40 bg-accent/40")}>
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <StageDot color={stage.color} />
        <h2 className="truncate text-sm font-semibold">{stage.name}</h2>
        <span className="text-xs text-muted-foreground tabular">{count}</span>
        <Button variant="ghost" size="icon-xs" className="ml-auto" onClick={onAdd} aria-label={`Новая сделка: ${stage.name}`}><Plus /></Button>
      </header>
      <div className="px-3 pb-2 text-xs text-muted-foreground tabular">{formatMoney(sum)}</div>
      <div ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">{children}</div>
    </section>
  );
}

function DealCard({ d, onOpen }: { d: Deal; onOpen: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: d.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} {...attributes} {...listeners}
      onClick={onOpen} onKeyDown={(e) => { if (e.key === "Enter") onOpen(); else listeners?.onKeyDown?.(e); }}
      className={cn("touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl", isDragging && "opacity-40")} data-testid={`deal-${d.title}`}>
      <DealCardView d={d} />
    </div>
  );
}

function DealCardView({ d, dragging }: { d: Deal; dragging?: boolean }) {
  return (
    <div className={cn("cursor-grab rounded-xl border bg-card p-3 shadow-xs transition-shadow hover:shadow-sm active:cursor-grabbing", dragging && "rotate-2 shadow-lg")}>
      <div className="text-sm leading-snug font-medium">{d.title}</div>
      <div className="mt-0.5 truncate text-xs text-muted-foreground">{d.clientName}</div>
      <div className="mt-2 flex items-center justify-between gap-2 text-xs">
        <span className="font-semibold tabular">{d.amount ? formatMoney(d.amount, d.currency) : <span className="font-normal text-muted-foreground">без суммы</span>}</span>
        {d.expectedCloseDate ? <span className="inline-flex items-center gap-1 text-muted-foreground"><CalendarDays className="size-3" />{formatDate(d.expectedCloseDate)}</span> : null}
      </div>
    </div>
  );
}
