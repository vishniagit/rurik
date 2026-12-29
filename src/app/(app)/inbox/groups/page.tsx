import Link from "next/link";
import { ArrowLeft, ExternalLink, MessagesSquare, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { requireUser } from "@/lib/auth/session";
import { formatDateTime } from "@/lib/format";
import { groupPermalink } from "@/lib/telegram/group-intake";
import { groupFeed } from "@/server/inbox/queries";
import { groupBoard } from "@/server/inbox/group-board";
import { GroupBoard } from "./group-board";
import { StatusChip } from "../inbox-shell";

export const metadata = { title: "Переписка групп Telegram" };

export default async function GroupFeed({ searchParams }: PageProps<"/inbox/groups">) {
  const me = await requireUser();
  const sp = await searchParams;
  const group = typeof sp.group === "string" && /^-[1-9]\d{0,15}$/.test(sp.group) ? sp.group : "";
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 200) : "";
  // Groups read by the director's bot are sorted by project. Their messages are open to administrators only.
  if (me.role === "admin") {
    const text = (v: unknown) => (typeof v === "string" ? v : "");
    const board = await groupBoard({ group: text(sp.group), project: text(sp.project), search: q, before: text(sp.before) });
    if (board) return <GroupBoard board={board} />;
  }
  const { groups, rows, next } = await groupFeed(group, q, typeof sp.before === "string" ? sp.before : "");
  return (
    <main className="mx-auto grid w-full max-w-3xl min-w-0 gap-4 pb-8">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <Link className="flex items-center gap-1" href="/inbox">
          <ArrowLeft size={16} />
          Входящие
        </Link>
        {me.role === "admin" && (
          <Link className="text-primary" href="/settings/telegram">
            Настроить группы
          </Link>
        )}
      </div>
      <header className="grid gap-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <MessagesSquare size={22} />
          Группы Telegram
        </h1>
        <p className="text-sm text-muted-foreground">
          Все полученные сообщения, включая разобранные и отклонённые. Новые сверху, время московское.
        </p>
      </header>
      <form
        className="flex min-w-0 flex-wrap gap-2"
        action="/inbox/groups"
        method="get"
        key={JSON.stringify([q, group])}
      >
        <select
          name="group"
          defaultValue={group}
          aria-label="Группа Telegram"
          className="h-10 w-full min-w-0 rounded-lg border bg-background px-2 text-sm sm:w-56"
        >
          <option value="">Все группы</option>
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name} · {g.id}
            </option>
          ))}
        </select>
        <Input
          type="search"
          defaultValue={q}
          name="q"
          maxLength={200}
          placeholder="Текст или автор"
          aria-label="Текст или автор"
          className="h-10 min-w-0 flex-1"
        />
        <Button type="submit" className="h-10">
          <Search size={16} />
          Найти
        </Button>
      </form>
      {(q || group || sp.before) && (
        <Link className="w-fit text-sm text-primary" href="/inbox/groups">
          Сбросить фильтры
        </Link>
      )}
      {!rows.length && (
        <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {q || group || sp.before
            ? "Сообщений по этим условиям нет."
            : "Пока нет доступных сообщений. После подключения группы отправьте в неё новый текст."}
        </div>
      )}
      {rows.map((row) => {
        const url = groupPermalink(row.ref);
        return (
          <article key={row.id} className="grid min-w-0 gap-3 rounded-xl border bg-card p-4 shadow-sm">
            <header className="grid min-w-0 gap-1">
              <h2 className="text-sm font-semibold [overflow-wrap:anywhere]">{row.author || "Группа Telegram"}</h2>
              <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span>{formatDateTime(row.sent ? new Date(Number(row.sent) * 1000) : row.received)}</span>
                {Number(row.edited) > 0 && <span>Изменено {formatDateTime(new Date(Number(row.edited) * 1000))}</span>}
                <StatusChip status={row.status} />
              </div>
            </header>
            <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{row.text}</p>
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-sm">
              <Link
                href={`/inbox/${row.id}`}
                prefetch={false}
                className="inline-flex min-h-9 items-center font-medium text-primary"
              >
                Открыть во входящих
              </Link>
              {url && (
                <a
                  className="inline-flex min-h-9 items-center gap-1 text-muted-foreground"
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Telegram <ExternalLink size={14} />
                </a>
              )}
            </footer>
          </article>
        );
      })}
      {next && (
        <Button asChild variant="outline">
          <Link href={`/inbox/groups?${new URLSearchParams({ group, q, before: next })}`}>Более ранние сообщения</Link>
        </Button>
      )}
    </main>
  );
}
