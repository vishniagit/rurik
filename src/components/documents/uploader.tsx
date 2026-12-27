"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, CloudUpload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type Target = { folderId?: string | null; clientId?: string | null; dealId?: string | null; documentId?: string | null; consultationId?: string | null };
type Progress = { name: string; pct: number };

function uploadOne(file: File, target: Target, onProgress: (pct: number) => void) {
  return new Promise<{ id: string }>((resolve, reject) => {
    const p = new URLSearchParams({ filename: file.name });
    for (const [k, v] of Object.entries(target)) if (v) p.set(k, v);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api/documents/upload?${p}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      const body = (() => { try { return JSON.parse(xhr.responseText); } catch { return {}; } })();
      if (xhr.status >= 200 && xhr.status < 300) {
        if (typeof body?.id === "string" && body.id) resolve(body);
        else reject(new Error("Загрузка не подтверждена. Проверьте вход в систему и список документов."));
      } else reject(new Error(body?.error ?? `Ошибка ${xhr.status}`));
    };
    xhr.onerror = () => reject(new Error("Нет соединения"));
    xhr.send(file);
  });
}

export function useUploader(target: Target, onDone?: (ids: string[]) => void) {
  const router = useRouter();
  const [progress, setProgress] = useState<Progress[]>([]);
  const upload = async (files: FileList | File[]) => {
    const list = Array.from(files);
    if (!list.length) return;
    setProgress(list.map((f) => ({ name: f.name, pct: 0 })));
    const ids: string[] = [];
    for (let i = 0; i < list.length; i++) {
      try {
        const r = await uploadOne(list[i], target, (pct) => setProgress((p) => p.map((x, j) => (j === i ? { ...x, pct } : x))));
        ids.push(r.id);
      } catch (e) {
        toast.error(`${list[i].name}: ${(e as Error).message}`);
      }
    }
    setProgress([]);
    if (ids.length) toast.success(ids.length === 1 ? "Файл загружен" : `Загружено файлов: ${ids.length}`);
    router.refresh();
    onDone?.(ids);
  };
  return { upload, progress, busy: progress.length > 0 };
}

export function UploadButtons({ target, label = "Загрузить", onDone, compact }: { target: Target; label?: string; onDone?: (ids: string[]) => void; compact?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const { upload, progress, busy } = useUploader(target, onDone);
  const total = progress.length ? Math.round(progress.reduce((s, p) => s + p.pct, 0) / progress.length) : 0;
  return (
    <div className="flex items-center gap-2">
      <input ref={input} type="file" multiple hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ""; }} data-testid="file-input" />
      <input ref={camera} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { if (e.target.files) void upload(e.target.files); e.target.value = ""; }} />
      <Button onClick={() => input.current?.click()} disabled={busy} size={compact ? "sm" : "default"}>
        {busy ? <Loader2 className="animate-spin" /> : <CloudUpload />}
        {busy ? `${total}%` : label}
      </Button>
      <Button variant="outline" size={compact ? "icon-sm" : "icon"} className="md:hidden" onClick={() => camera.current?.click()} aria-label="Сфотографировать документ" disabled={busy}><Camera /></Button>
    </div>
  );
}

/** Wrap an area: dropping files anywhere on it uploads them. */
export function DropZone({ target, children, className }: { target: Target; children: React.ReactNode; className?: string }) {
  const { upload, busy } = useUploader(target);
  const [over, setOver] = useState(false);
  return (
    <div
      className={cn("relative", className)}
      onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) void upload(e.dataTransfer.files); }}
    >
      {children}
      {over || busy ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary bg-accent/70 backdrop-blur-sm">
          <div className="flex items-center gap-2 font-medium text-accent-foreground">
            {busy ? <Loader2 className="size-5 animate-spin" /> : <CloudUpload className="size-5" />}
            {busy ? "Загружаем…" : "Отпустите, чтобы загрузить"}
          </div>
        </div>
      ) : null}
    </div>
  );
}
