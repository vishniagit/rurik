import Link from "next/link";
import { ArrowLeft, CircleCheck, ExternalLink, MessagesSquare, NotebookPen, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatDateTime, formatDue } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Board } from "@/server/inbox/group-board";

const plural = (n: number, one: string, few: string, many: string) =>
  n + " " + (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);

export function GroupBoard({ board }: { board: Board }) {
  const href = (patch: Record<string, string>) => {
    const q = new URLSearchParams(Object.entries({ group: board.group, project: board.project, q: board.search, ...patch }).filter(([, v]) => v));
    return "/inbox/groups" + (q.size ? "?" + q : "");
  };
  return (
    <main className="mx-auto grid w-full max-w-5xl min-w-0 gap-5 pb-8">
      <div className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
        <Link className="flex min-h-9 items-center gap-1" href="/inbox"><ArrowLeft size={16} />Входящие</Link>
      </div>
      <header className="grid gap-1">
        <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight"><MessagesSquare size={22} />Группы Telegram</h1>
        <p className="text-sm text-muted-foreground">
          {board.groups.filter((g) => !board.group || g.key === board.group).map((g) => "«" + g.title + "»" + (g.reading ? "" : " (чтение выключено)")).join(", ")}
          {" · "}{plural(board.total, "сообщение", "сообщения", "сообщений")}{" · известно участников: "}{board.people}
        </p>
      </header>
      {board.groups.length > 1 && (
        <nav aria-label="Группы" className="flex flex-wrap gap-2">
          {[{ key: "", title: "Все группы" }, ...board.groups].map((g) => (
            <Link key={g.key} href={href({ group: g.key, project: "" })} aria-current={g.key === board.group ? "page" : undefined}
              className={cn("inline-flex min-h-9 items-center rounded-lg border px-3 text-sm", g.key === board.group && "border-primary font-medium text-primary")}>{g.title}</Link>
          ))}
        </nav>
      )}
      <section aria-label="Проекты" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {board.projects.map((p) => {
          const id = p.id ?? "none", current = board.project === id;
          return (
            <Link key={id} href={href({ project: current ? "" : id })} aria-current={current ? "true" : undefined}
              className={cn("grid min-w-0 gap-1 rounded-xl border bg-card p-4 shadow-sm hover:bg-muted", current && "border-primary ring-1 ring-primary")}>
              <span className="text-sm font-semibold [overflow-wrap:anywhere]">{p.name}</span>
              <span className="text-xs text-muted-foreground">
                {plural(p.messages, "сообщение", "сообщения", "сообщений")} · {plural(p.tasks, "задача", "задачи", "задач")} · {plural(p.records, "запись", "записи", "записей")}
              </span>
            </Link>
          );
        })}
      </section>
      <form className="flex min-w-0 gap-2" action="/inbox/groups" method="get" key={JSON.stringify([board.search, board.group, board.project])}>
        {board.group && <input type="hidden" name="group" value={board.group} />}
        {board.project && <input type="hidden" name="project" value={board.project} />}
        <Input type="search" name="q" defaultValue={board.search} maxLength={200} placeholder="Текст или автор" aria-label="Текст или автор" className="h-10 min-w-0 flex-1" />
        <Button type="submit" className="h-10"><Search size={16} />Найти</Button>
      </form>
      {(board.search || board.project) && <Link className="w-fit text-sm text-primary" href={href({ q: "", project: "" })}>Показать всю переписку</Link>}
      {!board.rows.length && (
        <div className="rounded-xl border bg-card p-6 text-sm text-muted-foreground">
          {board.total ? "Сообщений по этим условиям нет." : "Группа подключена. Сообщения появятся здесь, когда участники напишут новые."}
        </div>
      )}
      <section aria-label="Переписка" className="grid gap-3">
        {board.rows.map((r) => (
          <article key={r.id} className="grid min-w-0 gap-2 rounded-xl border bg-card p-4 shadow-sm">
            <header className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
              <h2 className="text-sm font-semibold text-foreground [overflow-wrap:anywhere]">{r.author}</h2>
              <span>{formatDateTime(r.sentAt)}{r.editedAt ? " · изменено" : ""}</span>
              {board.groups.length > 1 && !board.group && <span>{r.group}</span>}
              <span className={cn("rounded-md border px-2 py-0.5", r.project && "border-primary/40 text-primary")}>
                {r.project ?? (r.sorted ? "Без проекта" : "Ждёт разбора")}
              </span>
              {r.url && <a className="ml-auto inline-flex min-h-8 items-center gap-1" href={r.url} target="_blank" rel="noopener noreferrer">Telegram <ExternalLink size={13} /></a>}
            </header>
            <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{r.text}</p>
            {(r.results.length > 0 || r.waiting > 0) && (
              <ul className="grid gap-1 border-t pt-2 text-sm">
                {r.results.map((x) => (
                  <li key={x.id} className="flex min-w-0 items-start gap-2">
                    {x.task ? <CircleCheck size={16} className="mt-0.5 shrink-0 text-primary" /> : <NotebookPen size={16} className="mt-0.5 shrink-0 text-muted-foreground" />}
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      <span className="text-muted-foreground">{x.label}: </span>
                      {x.task ? <Link className="font-medium text-primary" href="/tasks?view=all&who=all">{x.title}</Link> : x.title}
                      {x.dueAt && <span className="text-muted-foreground"> · {formatDue(x.dueAt, x.dueHasTime).label}</span>}
                    </span>
                  </li>
                ))}
                {r.waiting > 0 && <li className="text-muted-foreground">Ждёт уточнения в кабинете руководителя: {r.waiting}</li>}
              </ul>
            )}
          </article>
        ))}
      </section>
      {board.next && <Button asChild variant="outline"><Link href={href({ before: board.next })}>Более ранние сообщения</Link></Button>}
    </main>
  );
}
