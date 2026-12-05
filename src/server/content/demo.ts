import "server-only";
import { asc, inArray } from "drizzle-orm";
import { db } from "@/db";
import { activity, calendarEvent, client, consultation, consultationType, contact, deal, note, pipelineStage, servicePackage, task } from "@/db/schema";
import { getSetting, setSetting } from "@/lib/settings/store";

/**
 * Removable demo data: six fictitious clients of a consulting firm with contacts, deals, tasks, notes,
 * consultations and one prepaid package. Every client carries the «Демо» tag and the exact ids are kept in the
 * `demo` setting, so removal deletes only these rows (client cascades to the rest; calendar events are kept by id).
 * No billing documents: those would take real invoice numbers.
 */

export const DEMO_TAG = "Демо";

type StageKind = "open" | "won" | "lost";

/** A moment `days` from today at `hour`:`min` Moscow time. */
function msk(days: number, hour: number, min = 0) {
  const now = new Date();
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + days, hour - 3, min));
  return d;
}
const isoDate = (d: Date) => new Date(d.getTime() + 3 * 3600_000).toISOString().slice(0, 10);

type DemoConsult = { days: number; hour: number; topic: string; typeName: string; durationMin: number; status: "planned" | "done"; summary?: string; nextSteps?: string; format?: "online" | "office" | "phone" | "visit"; usePackage?: boolean };
type DemoClient = {
  kind: "company" | "person"; name: string; status: "lead" | "active" | "paused"; source: string; tags: string[]; description: string;
  phone?: string; email?: string;
  contacts: { name: string; position?: string; phone?: string; email?: string; isPrimary?: boolean }[];
  deal?: { title: string; amount: number; stage: { kind: StageKind; index?: number }; lossReason?: string; closedDaysAgo?: number };
  tasks: { title: string; days: number; hour?: number; priority?: "low" | "normal" | "high" }[];
  notes: string[];
  pack?: { title: string; hours: number; price: number; months: number };
  consults: DemoConsult[];
};

const DEMO: DemoClient[] = [
  {
    kind: "company", name: "ООО «Северная мануфактура»", status: "active", source: "Рекомендация", tags: ["Абонемент", "Постоянный"],
    description: "Производство текстиля. Сопровождаем по договорной работе с 2025 года.", phone: "+7 900 000-01-01", email: "office@example.com",
    contacts: [
      { name: "Анна Белова", position: "Генеральный директор", phone: "+7 900 000-01-02", email: "belova@example.com", isPrimary: true },
      { name: "Игорь Сомов", position: "Главный бухгалтер", phone: "+7 900 000-01-03" },
    ],
    deal: { title: "Сопровождение на 2027 год", amount: 360000, stage: { kind: "open", index: 2 } },
    tasks: [{ title: "Подготовить предложение по сопровождению на 2027 год", days: 2, priority: "high" }],
    notes: ["Анна предпочитает созвоны по вторникам и четвергам после 14:00. Документы присылает бухгалтер."],
    pack: { title: "Абонемент 10 часов", hours: 10, price: 50000, months: 6 },
    consults: [
      { days: -14, hour: 11, topic: "Проверка договора поставки", typeName: "Разбор документов", durationMin: 90, status: "done", usePackage: true, summary: "Разобрали договор поставки с новым контрагентом: 6 замечаний, главное — ответственность за просрочку.", nextSteps: "Клиент согласует правки с контрагентом до конца месяца." },
      { days: -5, hour: 15, topic: "Претензия от покупателя", typeName: "Консультация", durationMin: 60, status: "done", usePackage: true, summary: "Претензия обоснована частично. Подготовили позицию для ответа.", nextSteps: "Отправить ответ на претензию в течение 10 дней." },
      { days: 1, hour: 11, topic: "Итоги года: договоры и риски", typeName: "Консультация", durationMin: 60, status: "planned", format: "online", usePackage: true },
    ],
  },
  {
    kind: "company", name: "ИП Кравцов Денис Андреевич", status: "active", source: "Сайт", tags: ["Разовая консультация"],
    description: "Арендует помещение под магазин. Обратился по договору аренды.", phone: "+7 900 000-02-01",
    contacts: [{ name: "Денис Кравцов", position: "Индивидуальный предприниматель", phone: "+7 900 000-02-01", email: "kravtsov@example.com", isPrimary: true }],
    deal: { title: "Разбор договора аренды", amount: 15000, stage: { kind: "open", index: 3 } },
    tasks: [{ title: "Отправить замечания к договору аренды", days: 0, hour: 17 }],
    notes: ["Арендодатель торопит с подписанием, срок — до 15 числа."],
    consults: [
      { days: -3, hour: 12, topic: "Договор аренды торгового помещения", typeName: "Первичная консультация", durationMin: 60, status: "done", format: "office", summary: "Риски: одностороннее повышение ставки и штраф за досрочный выезд.", nextSteps: "Подготовить протокол разногласий." },
    ],
  },
  {
    kind: "person", name: "Мария Лебедева", status: "lead", source: "Рекомендация", tags: ["По рекомендации"],
    description: "Пришла по рекомендации ООО «Северная мануфактура». Вопрос по оформлению самозанятости.", phone: "+7 900 000-03-01",
    contacts: [],
    deal: { title: "Первичная консультация", amount: 5000, stage: { kind: "open", index: 0 } },
    tasks: [{ title: "Позвонить Марии и подтвердить встречу", days: 1, hour: 10 }],
    notes: [],
    consults: [{ days: 2, hour: 16, topic: "Самозанятость или ИП: что выбрать", typeName: "Первичная консультация", durationMin: 60, status: "planned", format: "phone" }],
  },
  {
    kind: "company", name: "ООО «ТехноСфера Плюс»", status: "active", source: "Звонок", tags: ["Сопровождение"],
    description: "IT-компания, 40 сотрудников. Хотят навести порядок в договорах с подрядчиками.", email: "info@example.com",
    contacts: [{ name: "Олег Миронов", position: "Операционный директор", phone: "+7 900 000-04-01", email: "mironov@example.com", isPrimary: true }],
    deal: { title: "Аудит договорной работы", amount: 120000, stage: { kind: "open", index: 1 } },
    tasks: [
      { title: "Подготовить КП на аудит договоров", days: -1, priority: "high" },
      { title: "Запросить у клиента реестр договоров", days: 3 },
    ],
    notes: ["Бюджет согласован на уровне директора, решение за собственником. Важно показать сроки по этапам."],
    consults: [],
  },
  {
    kind: "company", name: "АО «Речной порт Заречье»", status: "active", source: "Выставка", tags: ["Постоянный"],
    description: "Проверка пакета документов к тендеру.",
    contacts: [{ name: "Светлана Орлова", position: "Юрист", email: "orlova@example.com", isPrimary: true }],
    deal: { title: "Проверка пакета документов к тендеру", amount: 48000, stage: { kind: "won" }, closedDaysAgo: 4 },
    tasks: [],
    notes: ["Работа принята без замечаний. Следующий тендер — весной, предложить сопровождение заранее."],
    consults: [{ days: -8, hour: 10, topic: "Замечания к тендерной документации", typeName: "Разбор документов", durationMin: 90, status: "done", format: "online", summary: "Передали перечень замечаний, клиент исправил 9 из 10.", nextSteps: "Финальная проверка перед подачей." }],
  },
  {
    kind: "company", name: "ООО «Гранд Мебель»", status: "paused", source: "Почта", tags: [],
    description: "Запрашивали сопровождение, выбрали штатного юриста.",
    contacts: [{ name: "Павел Гриднев", position: "Директор", phone: "+7 900 000-06-01", isPrimary: true }],
    deal: { title: "Сопровождение", amount: 60000, stage: { kind: "lost" }, lossReason: "Дорого", closedDaysAgo: 20 },
    tasks: [{ title: "Напомнить о себе через три месяца", days: 90, priority: "low" }],
    notes: [],
    consults: [],
  },
];

export async function demoState() {
  const { value } = await getSetting("demo");
  if (!value.clients.length) return { present: false, clients: 0 };
  const rows = await db.select({ id: client.id }).from(client).where(inArray(client.id, value.clients));
  return { present: rows.length > 0, clients: rows.length };
}

export async function seedDemo(userId: string) {
  if ((await demoState()).present) return { created: 0, already: true };
  const stages = await db.select().from(pipelineStage).orderBy(asc(pipelineStage.position));
  const open = stages.filter((s) => s.kind === "open");
  const stageFor = (k: { kind: StageKind; index?: number }) =>
    (k.kind === "open" ? open[Math.min(k.index ?? 0, open.length - 1)] : stages.find((s) => s.kind === k.kind)) ?? open[0] ?? stages[0];
  if (!stages.length) throw new Error("Нет этапов воронки");
  const types = await db.select().from(consultationType);
  const typeId = (name: string) => types.find((t) => t.name === name)?.id ?? null;

  type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
  /** Timeline entry dated when it «happened», so the demo history reads naturally. */
  const act = (tx: Tx, a: { clientId: string; dealId?: string | null; type: string; summary: string; at: Date; refType?: string; refId?: string }) =>
    tx.insert(activity).values({ clientId: a.clientId, dealId: a.dealId ?? null, type: a.type, summary: a.summary.slice(0, 500), refType: a.refType, refId: a.refId, actorId: userId, createdAt: a.at });

  const clientIds: string[] = [];
  const eventIds: string[] = [];
  await db.transaction(async (tx) => {
    for (const c of DEMO) {
      const [row] = await tx.insert(client).values({
        kind: c.kind, name: c.name, status: c.status, source: c.source, tags: [DEMO_TAG, ...c.tags], description: c.description,
        phone: c.phone ?? null, email: c.email ?? null, ownerId: userId, createdBy: userId, createdAt: msk(-30, 10),
      }).returning({ id: client.id });
      clientIds.push(row.id);
      let last = msk(-30, 10);
      await act(tx, { clientId: row.id, type: "client_created", summary: c.name, at: last });
      for (const p of c.contacts) {
        await tx.insert(contact).values({ clientId: row.id, name: p.name, position: p.position ?? null, phone: p.phone ?? null, email: p.email ?? null, isPrimary: !!p.isPrimary, createdBy: userId });
        await act(tx, { clientId: row.id, type: "contact_added", summary: `${p.name}${p.position ? `, ${p.position}` : ""}`, at: msk(-30, 10, 5) });
      }
      let dealId: string | null = null;
      if (c.deal) {
        const st = stageFor(c.deal.stage);
        const closedAt = c.deal.closedDaysAgo !== undefined ? msk(-c.deal.closedDaysAgo, 12) : null;
        const [d] = await tx.insert(deal).values({
          clientId: row.id, title: c.deal.title, amount: String(c.deal.amount), stageId: st.id, ownerId: userId, createdBy: userId,
          closedAt, lossReason: c.deal.lossReason ?? null, createdAt: msk(-25, 12),
        }).returning({ id: deal.id });
        dealId = d.id;
        await act(tx, { clientId: row.id, dealId, type: "deal_created", summary: `Сделка «${c.deal.title}» (${st.name})`, at: msk(-25, 12) });
        if (closedAt) {
          await act(tx, { clientId: row.id, dealId, type: "deal_stage", summary: `«${c.deal.title}» → ${st.name}`, at: closedAt });
          if (c.deal.lossReason) await act(tx, { clientId: row.id, dealId, type: "deal_stage", summary: `«${c.deal.title}» — причина отказа: ${c.deal.lossReason}`, at: closedAt });
          if (closedAt > last) last = closedAt;
        }
      }
      for (const t of c.tasks) {
        const due = msk(t.days, t.hour ?? 12);
        await tx.insert(task).values({ title: t.title, dueAt: due, dueHasTime: t.hour !== undefined, priority: t.priority ?? "normal", assigneeId: userId, clientId: row.id, dealId, createdBy: userId });
      }
      for (const body of c.notes) {
        const at = msk(-10, 16);
        const [n] = await tx.insert(note).values({ clientId: row.id, body, createdBy: userId, createdAt: at }).returning({ id: note.id });
        await act(tx, { clientId: row.id, type: "note_added", summary: body.slice(0, 280), refType: "note", refId: n.id, at });
        if (at > last) last = at;
      }
      let packageId: string | null = null;
      if (c.pack) {
        const start = msk(-30, 12);
        const until = new Date(start); until.setUTCMonth(until.getUTCMonth() + c.pack.months);
        const [p] = await tx.insert(servicePackage).values({
          clientId: row.id, title: c.pack.title, minutesTotal: c.pack.hours * 60, price: String(c.pack.price), startedOn: isoDate(start), validUntil: isoDate(until), createdBy: userId,
        }).returning({ id: servicePackage.id });
        packageId = p.id;
      }
      for (const k of c.consults) {
        const startAt = msk(k.days, k.hour);
        let calendarEventId: string | null = null;
        if (k.status === "planned") {
          const [e] = await tx.insert(calendarEvent).values({
            title: `Консультация: ${k.topic}`, startAt, endAt: new Date(startAt.getTime() + k.durationMin * 60_000), clientId: row.id, dealId,
            attendeeIds: [userId], createdBy: userId,
          }).returning({ id: calendarEvent.id });
          calendarEventId = e.id;
          eventIds.push(e.id);
        }
        const charged = k.status === "done" && k.usePackage && packageId;
        const [cons] = await tx.insert(consultation).values({
          clientId: row.id, dealId, typeId: typeId(k.typeName), consultantId: userId, startAt, durationMin: k.durationMin, format: k.format ?? "online",
          status: k.status, topic: k.topic, summary: k.summary ?? null, nextSteps: k.nextSteps ?? null,
          packageId: charged ? packageId : null, packageMinutes: charged ? k.durationMin : null, calendarEventId, createdBy: userId,
        }).returning({ id: consultation.id });
        const at = k.status === "done" ? new Date(startAt.getTime() + k.durationMin * 60_000) : msk(-2, 11);
        await act(tx, {
          clientId: row.id, dealId, type: "consultation", refType: "consultation", refId: cons.id, at,
          summary: k.status === "done"
            ? `Проведена консультация «${k.topic}» (${k.durationMin >= 60 ? `${Math.floor(k.durationMin / 60)} ч${k.durationMin % 60 ? ` ${k.durationMin % 60} мин` : ""}` : `${k.durationMin} мин`})${k.summary ? `: ${k.summary}` : ""}`
            : `Запланирована консультация «${k.topic}»`,
        });
        if (at > last) last = at;
      }
      await tx.update(client).set({ lastActivityAt: last }).where(inArray(client.id, [row.id]));
    }
  });
  await setSetting("demo", { clients: clientIds, events: eventIds, createdAt: new Date().toISOString() }, {}, userId);
  return { created: clientIds.length, already: false };
}

export async function removeDemo(userId: string) {
  const { value } = await getSetting("demo");
  let removed = 0;
  await db.transaction(async (tx) => {
    if (value.events.length) await tx.delete(calendarEvent).where(inArray(calendarEvent.id, value.events));
    if (value.clients.length) {
      // Only rows we created and that still carry the demo tag.
      const rows = await tx.select({ id: client.id, tags: client.tags }).from(client).where(inArray(client.id, value.clients));
      const ids = rows.filter((r) => r.tags.includes(DEMO_TAG)).map((r) => r.id);
      if (ids.length) {
        await tx.delete(calendarEvent).where(inArray(calendarEvent.clientId, ids));
        removed = (await tx.delete(client).where(inArray(client.id, ids)).returning({ id: client.id })).length;
      }
    }
  });
  await setSetting("demo", { clients: [], events: [], createdAt: undefined }, {}, userId);
  return { removed };
}

