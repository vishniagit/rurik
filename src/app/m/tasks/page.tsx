import type { Metadata } from "next";
import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { dayKey } from "../dates";
import {db} from "@/db";
import {and,eq,isNull,inArray} from "drizzle-orm";
import {directorReceipt, directorTurn,directorRecord} from "@/db/schema";
import { allowed,enabled } from "@/server/director/access";
import { Thoughts } from "../director/thoughts";
import { TaskRow } from "../task-row";
import { BUCKETS, byBucket, byPerson, leaderTasks, toMTask, toReview, type Seg } from "../tasks-data";
import { Card, Group, Rows, Screen } from "../ui";

export const metadata: Metadata = { title: "Задачи" };

const SEGS = [["mine", "Мои"], ["personal", "Личные"], ["delegated", "Я поручил"], ["team", "Команда"]] as const;

/** Tasks by due day: mine, what I delegated (who and how late), or the whole team. */
export default async function TasksPage({ searchParams }: PageProps<"/m/tasks">) {
  const me = await requireUser();
  const sp = await searchParams;
  const seg = (SEGS.map((s) => s[0]) as string[]).includes(sp.seg as string) ? (sp.seg as Seg) : "mine";
  const today = dayKey(new Date());
  const [rows, review] = await Promise.all([leaderTasks(me.id, seg), seg === "delegated" ? toReview(me.id) : Promise.resolve([])]);
  const ids=[...rows,...review].map(r=>r.task.id);
  const related=enabled()&&ids.length?await db.transaction(async tx=>{
    const ps=await allowed(tx,me.id);
    const ok=(p:string|null)=>!p||ps.some(a=>a.id===p);
    const links=await tx.select({taskId:directorReceipt.taskId,projectId:directorReceipt.projectId,source:directorTurn.id}).from(directorReceipt).innerJoin(directorTurn,eq(directorTurn.id,directorReceipt.sourceId)).where(and(inArray(directorReceipt.taskId,ids),eq(directorReceipt.createdBy,me.id),isNull(directorReceipt.deletedAt),isNull(directorTurn.deletedAt)));
    const work=await tx.select({taskId:directorRecord.taskId,id:directorRecord.id,projectId:directorRecord.projectId}).from(directorRecord).where(and(eq(directorRecord.createdBy,me.id),inArray(directorRecord.taskId,ids),isNull(directorRecord.deletedAt)));
    return {links:links.filter(l=>ok(l.projectId)),work:work.filter(l=>ok(l.projectId))}
  }):undefined;
  const references=(id:string)=>({source:related?.links.find(l=>l.taskId===id)?.source,materials:related?.work.filter(l=>l.taskId===id).map(l=>l.id)});
  const groups = byBucket(rows, today);
  const people=seg==="delegated" || seg==="team" ? byPerson(rows,today):[];
  return (
    <Screen title="Задачи" sub={seg === "delegated" ? "Что вы поручили — по людям. «Напомнить» — в карточке задачи" : seg === "team" ? "Открытые задачи всей команды — у кого сколько и что просрочено" : seg === "personal" ? "Видите только вы — ни команда, ни другие администраторы" : undefined}>
      {enabled() && me.role==="admin" && <Thoughts/>}
      <nav className="dm-seg" aria-label="Чьи задачи">
        {SEGS.map(([k, l]) => <Link key={k} href={k === "mine" ? "/m/tasks" : `/m/tasks?seg=${k}`} aria-current={seg === k ? "page" : undefined}>{l}</Link>)}
      </nav>
      {review.length ? (
        <Group label="На проверке" count={review.length}>
          <Card><Rows>{review.map((r) => <TaskRow key={r.task.id} {...references(r.task.id)} t={toMTask(r, today, true, me.id)} canEdit />)}</Rows></Card>
        </Group>
      ) : null}
      {rows.length === 0 && review.length ? null : rows.length === 0 ? (
        <Card pad><p className="dm-note" style={{ color: "var(--dm-muted)" }}>{seg === "delegated" ? "Открытых поручений нет. Поручить задачу — «+» и выберите, кому." : seg === "personal" ? "Личных задач нет. Добавить — «+», переключатель «Личная»." : "Открытых задач нет."}</p></Card>
      ) : seg === "delegated" || seg === "team" ? people.map((p) => (
        <Group key={p.id} label={`${p.name}${p.overdue ? ` · просрочено ${p.overdue}` : ""}`} count={p.rows.length}>
          <Card>
            <div className="dm-person-summary">
              <span>Не приняли · {p.rows.filter(r=>r.task.reviewBy && !r.task.ackAt).length}</span>
              <span>С переносом · {p.rows.filter(r=>r.task.postponements.length).length}</span>
            </div>
            <Rows>{p.rows.map((r) => <TaskRow key={r.task.id} {...references(r.task.id)} t={toMTask(r, today, false, me.id)} canEdit />)}</Rows></Card>
        </Group>
      )) : BUCKETS.map((b) => {
        const list = groups.get(b.id) ?? [];
        if (!list.length) return null;
        return (
          <Group key={b.id} label={b.label} count={list.length}>
            <Card><Rows>{list.map((r) => <TaskRow key={r.task.id} {...references(r.task.id)} t={toMTask(r, today, seg !== "mine" && seg !== "personal", me.id)} canEdit />)}</Rows></Card>
          </Group>
        );
      })}
    </Screen>
  );
}
