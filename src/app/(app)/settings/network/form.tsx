"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { saveNetworkAccess } from "@/server/network/actions";

type Mode = "any" | "local" | "list";
const MODES: [Mode, string, string][] = [
  ["any", "Открыт всем", "Принимает подключения с любого адреса, который до него дотягивается. Удобно, пока платформа дорабатывается. В интернет это его само не публикует — для этого нужен проброс на роутере или сервере."],
  ["local", "Только локальная сеть и VPN", "Домашние и офисные сети (192.168…, 10…, 172.16–31…) и VPN."],
  ["list", "Только указанные адреса", "Перечислите адреса или сети по одному в строке."],
];

export function AccessForm({ initial }: { initial: { mode: Mode; allow: string } }) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [allow, setAllow] = useState(initial.allow);
  const [pending, start] = useTransition();
  return (
    <form className="grid gap-4" onSubmit={(e) => {
      e.preventDefault();
      start(async () => { const r = await saveNetworkAccess({ mode, allow }); (r.ok ? toast.success : toast.error)(r.message ?? r.error ?? ""); router.refresh(); });
    }}>
      <fieldset className="grid gap-2">
        <legend className="sr-only">Режим доступа</legend>
        {MODES.map(([value, title, hint]) => (
          <label key={value} className="flex cursor-pointer gap-3 rounded-lg border p-3 has-checked:border-primary">
            <input type="radio" name="mode" value={value} checked={mode === value} onChange={() => setMode(value)} className="mt-0.5 size-4 accent-primary" aria-label={title} />
            <span className="grid gap-0.5"><span className="text-sm font-medium">{title}</span><span className="text-xs text-muted-foreground">{hint}</span></span>
          </label>
        ))}
      </fieldset>
      {mode === "list" ? (
        <Textarea aria-label="Разрешённые адреса и сети" rows={4} value={allow} onChange={(e) => setAllow(e.target.value)} placeholder={"192.168.10.0/24\n10.77.0.0/24"} className="font-mono" />
      ) : null}
      <Button type="submit" className="w-fit" disabled={pending}>Сохранить</Button>
      <p className="text-xs text-muted-foreground">Если доступ случайно закрылся, на самом компьютере: <code className="font-mono">cd ~/ryurik &amp;&amp; pnpm network:open</code></p>
    </form>
  );
}
