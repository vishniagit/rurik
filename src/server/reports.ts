import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

const M = (col: string) => sql.raw(`to_char(date_trunc('month', ${col} at time zone 'Europe/Moscow'), 'YYYY-MM')`);

export async function reportsData(months = 6) {
  const since = sql`date_trunc('month', now() at time zone 'Europe/Moscow') - make_interval(months => ${months - 1})`;
  const [revenue, winrate, perUser, sources, dormant, cycle] = await Promise.all([
    db.execute<{ m: string; sum: string; n: number }>(sql`
      select ${M("d.closed_at")} m, coalesce(sum(d.amount), 0)::text sum, count(*)::int n
      from deal d join pipeline_stage s on s.id = d.stage_id
      where s.kind = 'won' and d.deleted_at is null and d.closed_at is not null and (d.closed_at at time zone 'Europe/Moscow') >= ${since}
      group by 1 order by 1`),
    db.execute<{ m: string; won: number; lost: number }>(sql`
      select ${M("d.closed_at")} m, count(*) filter (where s.kind = 'won')::int won, count(*) filter (where s.kind = 'lost')::int lost
      from deal d join pipeline_stage s on s.id = d.stage_id
      where s.kind in ('won','lost') and d.deleted_at is null and d.closed_at is not null and (d.closed_at at time zone 'Europe/Moscow') >= ${since}
      group by 1 order by 1`),
    db.execute<{ name: string; n: number }>(sql`
      select u.name, count(*)::int n from task t join "user" u on u.id = t.assignee_id
      where t.status = 'done' and t.completed_at >= date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'
      group by u.name order by n desc limit 12`),
    db.execute<{ source: string; n: number }>(sql`
      select source, count(*)::int n from inbox_item
      where created_at >= date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'
      group by source order by n desc`),
    db.execute<{ id: string; name: string; last: string | null; owner: string | null }>(sql`
      select c.id, c.name, coalesce(c.last_activity_at, c.created_at)::text last, u.name owner from client c left join "user" u on u.id = c.owner_id
      where c.deleted_at is null and c.status = 'active' and coalesce(c.last_activity_at, c.created_at) < now() - interval '30 days'
      order by coalesce(c.last_activity_at, c.created_at) asc limit 20`),
    db.execute<{ days: string | null }>(sql`
      select round(avg(extract(epoch from (d.closed_at - d.created_at)) / 86400))::text days
      from deal d join pipeline_stage s on s.id = d.stage_id where s.kind = 'won' and d.closed_at is not null and d.deleted_at is null`),
  ]);
  // Fill missing months with zeros so the x-axis is continuous.
  const keys: string[] = [];
  const now = new Date();
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 15));
    keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  }
  const rev = new Map(revenue.map((r) => [r.m, r]));
  const wr = new Map(winrate.map((r) => [r.m, r]));
  return {
    revenue: keys.map((k) => ({ m: k, sum: Number(rev.get(k)?.sum ?? 0), n: rev.get(k)?.n ?? 0 })),
    winrate: keys.map((k) => { const r = wr.get(k); const t = (r?.won ?? 0) + (r?.lost ?? 0); return { m: k, rate: t ? Math.round(((r?.won ?? 0) / t) * 100) : null, won: r?.won ?? 0, lost: r?.lost ?? 0 }; }),
    perUser: [...perUser],
    sources: [...sources],
    dormant: [...dormant],
    cycleDays: cycle[0]?.days ? Number(cycle[0].days) : null,
  };
}
