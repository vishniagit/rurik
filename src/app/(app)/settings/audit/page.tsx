import type { Metadata } from "next";
import { desc, eq, ilike } from "drizzle-orm";
import { db } from "@/db";
import { auditLog, user } from "@/db/schema";
import { requireRole } from "@/lib/auth/session";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatDateTime } from "@/lib/format";
import { AuditFilter } from "./filter";

export const metadata: Metadata = { title: "Журнал действий" };

const LABELS: Record<string, string> = {
  "client.delete": "Удалён клиент", "deal.delete": "Удалена сделка", "document.delete": "Удалён документ", "folder.delete": "Удалена папка",
  "event.delete": "Удалено событие", "clients.export": "Экспорт клиентов", "clients.import": "Импорт клиентов", "backup.manual": "Копия вручную",
  "stage.create": "Этап создан", "stage.update": "Этап изменён", "stage.delete": "Этап удалён", "ai.feedback.clear": "Очищены исправления AI",
};
const label = (a: string) => LABELS[a] ?? (a.startsWith("settings.") ? `Настройки: ${a.slice(9)}` : a);

export default async function AuditPage({ searchParams }: PageProps<"/settings/audit">) {
  await requireRole("admin");
  const { q } = await searchParams;
  const rows = await db.select({ a: auditLog, actor: user.name }).from(auditLog).leftJoin(user, eq(user.id, auditLog.actorId))
    .where(typeof q === "string" && q ? ilike(auditLog.action, `%${q}%`) : undefined).orderBy(desc(auditLog.createdAt)).limit(300);
  return (
    <div className="grid gap-3">
      <AuditFilter q={typeof q === "string" ? q : ""} />
      <Card className="overflow-hidden p-0">
        <Table>
          <TableHeader><TableRow><TableHead>Когда</TableHead><TableHead>Кто</TableHead><TableHead>Действие</TableHead><TableHead className="hidden md:table-cell">Подробности</TableHead></TableRow></TableHeader>
          <TableBody>
            {rows.length === 0 ? <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">Записей нет</TableCell></TableRow> : rows.map(({ a, actor }) => (
              <TableRow key={a.id}>
                <TableCell className="whitespace-nowrap text-muted-foreground tabular">{formatDateTime(a.createdAt)}</TableCell>
                <TableCell>{actor ?? "Система"}</TableCell>
                <TableCell>{label(a.action)}</TableCell>
                <TableCell className="hidden max-w-80 truncate font-mono text-xs text-muted-foreground md:table-cell">{Object.keys(a.details).length ? JSON.stringify(a.details) : ""}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
}
