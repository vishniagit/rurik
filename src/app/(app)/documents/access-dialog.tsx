"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FormDialog } from "@/components/crm/form-dialog";
import { setFolderAccess } from "@/server/documents/actions";

const MODES = [["all", "Все сотрудники"], ["admins", "Только администраторы"], ["users", "Выбранные сотрудники"]] as const;

export function AccessDialog({ folder, users, onClose }: {
  folder: { id: string; name: string; access: string; accessUserIds: string[] }; users: { id: string; name: string }[]; onClose: () => void;
}) {
  const router = useRouter();
  const [mode, setMode] = useState(folder.access);
  return (
    <FormDialog open onOpenChange={(o) => !o && onClose()} title={`Доступ: ${folder.name}`} description="Действует на папку и всё внутри. Администраторы видят всегда."
      onSubmit={async (fd) => {
        const r = await setFolderAccess(folder.id, mode, fd.getAll("users").map(String));
        return { ok: r.ok, error: r.error, message: r.message };
      }}
      onDone={() => router.refresh()}>
      {() => (
        <div className="grid gap-3">
          {MODES.map(([v, l]) => (
            <label key={v} className="flex items-center gap-2 text-sm">
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="size-4 accent-primary" />{l}
            </label>
          ))}
          {mode === "users" ? (
            <fieldset className="grid max-h-56 gap-2 overflow-y-auto rounded-lg border p-3">
              <legend className="sr-only">Сотрудники</legend>
              {users.map((u) => (
                <label key={u.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="users" value={u.id} defaultChecked={folder.accessUserIds.includes(u.id)} className="size-4 accent-primary" />{u.name}
                </label>
              ))}
            </fieldset>
          ) : null}
        </div>
      )}
    </FormDialog>
  );
}
