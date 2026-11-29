import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { listTrash } from "@/server/documents/queries";
import { TrashList } from "./list";

export const metadata: Metadata = { title: "Корзина" };

export default async function TrashPage() {
  const me = await requireUser();
  const [rows, docs] = await Promise.all([listTrash(), getSetting("documents")]);
  const days = docs.value.trashDays;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4">
      <Link href="/documents" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />Документы</Link>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Корзина</h1>
        <p className="text-sm text-muted-foreground">{days ? `Файлы удаляются окончательно через ${days} дн.` : "Файлы лежат здесь, пока администратор не удалит их окончательно."}</p>
      </div>
      <TrashList isAdmin={me.role === "admin"} canEdit={me.role !== "observer"} rows={rows.map((r) => ({ ...r, deletedAt: r.deletedAt!.toISOString() }))} />
    </div>
  );
}
