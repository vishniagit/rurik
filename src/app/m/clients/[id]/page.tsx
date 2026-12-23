import { LEADER_FOCUS } from "../../mode";
import { notFound, redirect } from "next/navigation";
import { ClientMemory } from "../../client-memory";
import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, Mail, Monitor, Phone } from "lucide-react";
import { requireUser } from "@/lib/auth/session";
import { ACTIVITY_LABELS, CLIENT_KINDS, CLIENT_STATUSES, formatMoney, plural } from "@/lib/crm/constants";
import { formatAgo, formatDateTime } from "@/lib/format";
import { clientSnapshot } from "@/server/client-snapshot";
import { getClient } from "@/server/crm";
import { ownerScope } from "@/server/scope";
import { Card, Empty, Group, Row, Rows, Screen } from "../../ui";

export async function generateMetadata({ params }: PageProps<"/m/clients/[id]">): Promise<Metadata> {
  if (LEADER_FOCUS) redirect("/m");
  const me = await requireUser();
  const { id } = await params;
  const c = /^[0-9a-f-]{36}$/.test(id) ? await getClient(id, await ownerScope(me)) : null;
  return { title: c?.name ?? "Клиент" };
}

/** The client on one screen: what is going on now, how to reach them, notes and history. */
export default async function ClientPage({ params }: PageProps<"/m/clients/[id]">) {
  if (LEADER_FOCUS) redirect("/m");
  const me = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const c = await getClient(id, await ownerScope(me), me.id);
  if (!c) notFound();
  const s = await clientSnapshot(c.id, me.id);
  const primary = c.contacts.find((x) => x.isPrimary) ?? c.contacts[0];
  const phone = c.phone ?? primary?.phone ?? null;
  const email = c.email ?? primary?.email ?? null;
  const status = CLIENT_STATUSES[c.status as keyof typeof CLIENT_STATUSES];
  return (
    <Screen title={c.name} sub={[CLIENT_KINDS[c.kind as keyof typeof CLIENT_KINDS], status?.label, c.ownerName ? `ответственный ${c.ownerName}` : null].filter(Boolean).join(" · ")}
      top={<Link href="/m/clients" className="inline-flex items-center gap-1"><ChevronLeft className="size-5" />Клиенты</Link>}>
      <div className="dm-actions">
        {phone ? <a className="dm-button" href={`tel:${phone.replace(/[^\d+]/g, "")}`}><Phone />Позвонить</a> : null}
        {email ? <a className="dm-button" href={`mailto:${email}`}><Mail />Написать</a> : null}
        <Link className="dm-button" href={`/clients/${c.id}`}><Monitor />В Рюрике</Link>
      </div>

      <ClientMemory clientId={c.id} entries={c.notes.map(({note:n,authorName})=>({
        id:n.id, text:n.body, author:authorName??"Система", at:n.createdAt.toISOString(), pinned:n.pinned, source:n.source,
      }))}/>
      <Card><Rows><Row href={`/m/documents?client=${c.id}`} title="Документы и оплаты" sub="Входящие и папки контрагента" chevron /></Rows></Card>
      <Group label="Сейчас">
        <Card>
          <Rows>
            <Row wrap title={s.lastTalk ? s.lastTalk.summary : "Контактов пока не было"} sub={s.lastTalk ? `${ACTIVITY_LABELS[s.lastTalk.type] ?? "Последний контакт"} · ${formatAgo(s.lastTalk.at)}` : "Последний контакт"} />
            <Row wrap title={s.next ? s.next.text : "Ничего не запланировано"} sub={s.next ? `Следующий шаг · ${s.next.when}` : "Поставьте задачу или встречу — кнопка «+»"} metaTone="danger"
              meta={s.overdueTask?.overdue && s.nextIsTask ? "просрочено" : undefined} />
            {/* The last held consultation is often the last contact itself — then its row would repeat it. */}
            {s.lastConsult && !(s.lastTalk?.type === "consultation" && s.lastConsult.summary && s.lastTalk.summary.includes(s.lastConsult.summary)) ? (
              <Row wrap title={s.lastConsult.summary || s.lastConsult.topic} sub={`Консультация «${s.lastConsult.topic}» · ${formatDateTime(s.lastConsult.at)}${s.lastConsult.nextSteps ? ` · дальше: ${s.lastConsult.nextSteps}` : ""}`} />
            ) : null}
            <Row title={s.openDeals.length ? `${s.openDeals.length} ${plural(s.openDeals.length, "сделка", "сделки", "сделок")} на ${formatMoney(s.dealsSum)}` : "Открытых сделок нет"}
              sub={s.openDeals.map((x) => `${x.title} — ${x.stage}`).join(" · ") || "Сделки в работе"} wrap />
            <Row title={s.unpaid ? `Ждём оплату ${formatMoney(s.unpaid)}` : "Долгов нет"} metaTone="danger" meta={s.overdueInvoices ? `просрочено ${s.overdueInvoices}` : undefined}
              sub={s.lastPay ? `Последняя оплата ${formatMoney(s.lastPay.amount)} · ${s.lastPay.date.split("-").reverse().join(".")}` : "Оплат ещё не было"} />
          </Rows>
        </Card>
      </Group>

      {c.contacts.length ? (
        <Group label="Контакты" count={c.contacts.length}>
          <Card>
            <Rows>
              {c.contacts.map((x) => (
                <Row key={x.id} title={x.name} sub={[x.position, x.phone, x.email].filter(Boolean).join(" · ")}
                  href={x.phone ? `tel:${x.phone.replace(/[^\d+]/g, "")}` : x.email ? `mailto:${x.email}` : undefined} meta={x.isPrimary ? "основной" : undefined} />
              ))}
            </Rows>
          </Card>
        </Group>
      ) : null}

      <Group label="История" action={{ href: `/clients/${c.id}`, label: "Вся" }}>
        <Card>
          {c.timeline.length ? (
            <Rows>{c.timeline.slice(0, 10).map(({ activity: a, actorName }) => <Row key={a.id} wrap title={a.summary} sub={`${ACTIVITY_LABELS[a.type] ?? "Событие"} · ${actorName ?? "Система"} · ${formatAgo(a.createdAt)}`} />)}</Rows>
          ) : <Empty>Событий пока нет.</Empty>}
        </Card>
      </Group>
    </Screen>
  );
}
