"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowUp, LoaderCircle, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { saveTask } from "@/server/crm-actions";

/** Quick capture keeps the dashboard open. The deadline follows the Moscow workday. */
export function AddTodayTask() {
  const [title, setTitle] = useState("");
  const [pending, start] = useTransition();
  const router = useRouter();

  return (
    <form className="flex items-center gap-2 rounded-xl border bg-background/70 p-1.5 pl-3 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/20"
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || !title.trim()) return;
        const data = new FormData();
        data.set("title", title.trim());
        data.set("dueDate", new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date()));
        start(async () => {
          try {
            const result = await saveTask(null, data);
            if (!result.ok) { toast.error(result.error ?? "Не удалось создать задачу"); return; }
            setTitle("");
            toast.success("Задача добавлена на сегодня");
            router.refresh();
          } catch {
            toast.error("Не удалось подтвердить сохранение. Проверьте список задач.");
          }
        });
      }}>
      <Plus aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      <input type="text" aria-label="Задача на сегодня" placeholder="Добавить задачу на сегодня" maxLength={500}
        value={title} onChange={(event) => setTitle(event.target.value)} readOnly={pending}
        className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
      <Button type="submit" size="icon" aria-label="Добавить задачу на сегодня" disabled={pending || !title.trim()}>
        {pending ? <LoaderCircle className="animate-spin" /> : <ArrowUp />}
      </Button>
    </form>
  );
}
