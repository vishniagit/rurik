import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/db";

const M = (col: string) => sql.raw(`to_char(date_trunc('month', ${col} at time zone 'Europe/Moscow'), 'YYYY-MM')`);

/** The last `months` months as YYYY-MM, by Moscow time. */
function monthKeys(months: number) {
  const [y, m] = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date()).split("-").map(Number);
  return Array.from({ length: months }, (_, i) => new Date(Date.UTC(y, m - 1 - (months - 1 - i), 15)).toISOString().slice(0, 7));
}

export async function lossReasons(scopeOwner: string | null = null) {
  const rows = await db.execute<{ reason: string; n: number }>(sql`
    select coalesce(d.loss_reason, 'не указана') reason, count(*)::int n from deal d join pipeline_stage s on s.id = d.stage_id
    where s.kind = 'lost' and d.deleted_at is null and d.closed_at >= now() - interval '6 months'
      ${scopeOwner ? sql`and (d.owner_id = ${scopeOwner} or d.client_id in (select id from client where owner_id = ${scopeOwner}))` : sql``}
    group by 1 order by n desc limit 10`);
  return [...rows];
}

/** Money actually received (payments) and invoiced, by month, plus the open-deal funnel. */
export async function moneyReport(months = 6, scopeOwner: string | null = null) {
  const own = (col: string) => (scopeOwner ? sql`and ${sql.raw(col)} in (select id from client where owner_id = ${scopeOwner})` : sql``);
  const since = sql`(date_trunc('month', now() at time zone 'Europe/Moscow') - make_interval(months => ${months - 1}))::date`;
  const [paid, invoiced, funnel] = await Promise.all([
    db.execute<{ m: string; sum: string }>(sql`select to_char(p.date, 'YYYY-MM') m, sum(p.amount)::text sum from payment p where p.date >= ${since} ${own("p.client_id")} group by 1`),
    db.execute<{ m: string; sum: string }>(sql`select to_char(b.date, 'YYYY-MM') m, sum(b.total)::text sum from billing_doc b
      where b.kind = 'invoice' and b.deleted_at is null and b.status <> 'cancelled' and b.date >= ${since} ${own("b.client_id")} group by 1`),
    db.execute<{ name: string; n: number; sum: string }>(sql`select s.name, count(d.id)::int n, coalesce(sum(d.amount), 0)::text sum
      from pipeline_stage s left join deal d on d.stage_id = s.id and d.deleted_at is null ${scopeOwner ? sql`and (d.owner_id = ${scopeOwner} or d.client_id in (select id from client where owner_id = ${scopeOwner}))` : sql``}
      where s.kind = 'open' group by s.id, s.name, s.position order by s.position`),
  ]);
  const keys = monthKeys(months);
  const p = new Map(paid.map((r) => [r.m, Number(r.sum)]));
  const inv = new Map(invoiced.map((r) => [r.m, Number(r.sum)]));
  return {
    months: keys.map((m) => ({ m, paid: p.get(m) ?? 0, invoiced: inv.get(m) ?? 0 })),
    funnel: funnel.map((f) => ({ name: f.name, n: f.n, sum: Number(f.sum) })),
  };
}

/** Totals stay shared by design; per-client lists respect «только свои клиенты» (`scopeOwner`). */
export async function reportsData(months = 6, scopeOwner: string | null = null) {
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
      where t.status = 'done' and not t.is_private and t.completed_at >= date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'
      group by u.name order by n desc limit 12`),
    db.execute<{ source: string; n: number }>(sql`
      select source, count(*)::int n from inbox_item
      where created_at >= date_trunc('month', now() at time zone 'Europe/Moscow') at time zone 'Europe/Moscow'
      group by source order by n desc`),
    db.execute<{ id: string; name: string; last: string | null; owner: string | null }>(sql`
      select c.id, c.name, coalesce(c.last_activity_at, c.created_at)::text last, u.name owner from client c left join "user" u on u.id = c.owner_id
      where c.deleted_at is null and c.status = 'active' and coalesce(c.last_activity_at, c.created_at) < now() - interval '30 days'
        ${scopeOwner ? sql`and c.owner_id = ${scopeOwner}` : sql``}
      order by coalesce(c.last_activity_at, c.created_at) asc limit 20`),
    db.execute<{ days: string | null }>(sql`
      select round(avg(extract(epoch from (d.closed_at - d.created_at)) / 86400))::text days
      from deal d join pipeline_stage s on s.id = d.stage_id where s.kind = 'won' and d.closed_at is not null and d.deleted_at is null`),
  ]);
  // Fill missing months with zeros so the x-axis is continuous.
  const keys = monthKeys(months);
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
