import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { consultationType, dictionaryItem, knowledgeArticle, product } from "@/db/schema";

/**
 * Starter content a consulting firm keeps: consultation types, services, tag and loss-reason dictionaries,
 * and knowledge-base articles on how to work in Рюрик. Idempotent: adds only what is missing (by name / title),
 * never changes or removes what the team already has. Prices start at 0 — the owner sets them.
 */

export const STARTER_TYPES = [
  { name: "Первичная консультация", durationMin: 60 },
  { name: "Консультация", durationMin: 60 },
  { name: "Экспресс-консультация", durationMin: 30 },
  { name: "Разбор документов", durationMin: 90 },
  { name: "Выездная встреча", durationMin: 120 },
];

export const STARTER_SERVICES = [
  { name: "Консультация", unit: "час", description: "Консультация специалиста, 1 час" },
  { name: "Экспресс-консультация", unit: "услуга", description: "Короткий ответ на один вопрос, до 30 минут" },
  { name: "Разбор и проверка документов", unit: "услуга", description: "Анализ договора или пакета документов с письменными замечаниями" },
  { name: "Подготовка документа", unit: "услуга", description: "Договор, письмо, заявление или иной документ под задачу клиента" },
  { name: "Абонемент на консультации, 10 часов", unit: "услуга", description: "Предоплаченный пакет часов; списывается по проведённым консультациям" },
  { name: "Сопровождение, месяц", unit: "мес", description: "Постоянное сопровождение клиента в течение месяца" },
  { name: "Выезд к клиенту", unit: "услуга", description: "Встреча на территории клиента" },
];

export const STARTER_DICTIONARIES: { dictionary: "client_tag" | "deal_loss_reason"; values: string[] }[] = [
  { dictionary: "client_tag", values: ["Постоянный", "Абонемент", "Разовая консультация", "Сопровождение", "По рекомендации", "VIP"] },
  { dictionary: "deal_loss_reason", values: ["Дорого", "Выбрали другого консультанта", "Вопрос решился сам", "Не вышли на связь", "Не наш профиль"] },
];

const HOWTO = "Как работать в Рюрике";
const CONSULT = "Консультации и клиенты";
const RULES = "Порядок работы";

export const STARTER_ARTICLES: { title: string; category: string; pinned?: boolean; body: string }[] = [
  {
    title: "Быстрый старт: первый день в Рюрике",
    category: HOWTO,
    pinned: true,
    body: `Рюрик — внутренняя система компании для ведения дел клиентов. Здесь хранится всё о клиенте: контакты, консультации, договоры, счета, переписка и файлы.

**С чего начать**
1. Включите защиту входа: Настройки → Безопасность → двухфакторная проверка.
2. Привяжите Telegram в профиле (Настройки → Профиль): туда приходят напоминания о задачах и встречах.
3. Откройте [Сводку](/dashboard) — это главное на сегодня: что разобрать, задачи, ближайшие встречи и деньги.

**Где что лежит**
- [Входящие](/inbox) — новые письма, сообщения и файлы, которые нужно разобрать и привязать к клиенту.
- [Клиенты](/clients) — карточки компаний и людей.
- [Консультации](/consultations) — запись, итоги встреч и абонементы.
- [Финансы](/billing) — КП, счета, акты, договоры и оплаты.
- [Задачи](/tasks) и [Календарь](/calendar) — сроки и встречи команды.
- [Документы](/documents) — файлы по папкам клиентов.

**Быстрый поиск**
Нажмите Ctrl+K (на телефоне — строка поиска сверху): находит клиентов, сделки, задачи, документы, письма и статьи.`,
  },
  {
    title: "Как завести клиента",
    category: HOWTO,
    body: `1. [Клиенты](/clients) → кнопка «Клиент».
2. Выберите тип: компания или человек. Для компании достаточно ИНН — реквизиты можно заполнить из реестра, если подключён сервис проверки.
3. Укажите ответственного и источник обращения (сайт, рекомендация, звонок…).
4. Добавьте контактных лиц: имя, должность, телефон, email, Telegram.

**Полезно знать**
- Если похожий клиент уже есть, Рюрик предупредит о возможном дубле.
- Теги помогают фильтровать список: «Абонемент», «Постоянный», «VIP» и другие.
- Всё, что происходит с клиентом, попадает в ленту карточки: заметки, задачи, письма, консультации, документы.`,
  },
  {
    title: "Как записать клиента на консультацию",
    category: CONSULT,
    body: `1. Откройте карточку клиента → блок «Консультации» → «Записать». Или раздел [Консультации](/consultations).
2. Выберите вид консультации — длительность и цена подставятся сами.
3. Укажите дату, время, формат (онлайн, в офисе, по телефону, выезд) и консультанта.
4. Консультация появится в [Календаре](/calendar), консультант получит уведомление.

**После встречи**
- Отметьте результат: «Проведена», «Отменена» или «Не пришёл».
- Заполните итоги и следующие шаги — их увидит вся команда в ленте клиента.
- Если у клиента есть абонемент, минуты спишутся автоматически; остаток виден в карточке.`,
  },
  {
    title: "Абонементы: предоплаченные часы",
    category: CONSULT,
    body: `Абонемент — пакет часов, который клиент оплатил заранее.

**Как оформить**
Карточка клиента → «Консультации» → «Абонемент»: название, количество часов, цена, срок действия. Счёт на абонемент можно выставить сразу.

**Как списывается**
- Каждая проведённая консультация списывает свою длительность из действующего абонемента.
- Если часов не хватает, остаток консультации выставляется отдельно.
- Когда остаётся мало часов, ответственный получает напоминание — хороший повод предложить продление.

Порог «мало часов» и правило оплаты неявки настраиваются в разделе Настройки → CRM и консультации.`,
  },
  {
    title: "Счета, акты и оплаты",
    category: HOWTO,
    body: `**Выставить документ**
[Финансы](/billing) → «Новый документ», или из карточки клиента / сделки. Доступны коммерческое предложение, счёт, акт и договор. Услуги подставляются из справочника [Услуги](/billing/products).

**Отметить оплату**
- Вручную: откройте счёт → «Оплата».
- Пакетно: [Оплаты](/billing/payments) → загрузите банковскую выписку «для 1С» (kl_to_1c.txt). Поступления привяжутся к счетам по номеру в назначении платежа или по ИНН и сумме.

**Кто должен**
[Должники](/billing/debts) — неоплаченные и просроченные счета по клиентам.

Реквизиты компании, печать и подпись для документов — Настройки → Реквизиты и документы.`,
  },
  {
    title: "Задачи и напоминания",
    category: HOWTO,
    body: `- Задачу можно поставить из карточки клиента, в разделе [Задачи](/tasks) или через Ctrl+K.
- У задачи есть срок, исполнитель, приоритет и повтор (каждый день, по будням, раз в неделю, раз в месяц).
- Напоминания приходят в Рюрик, в Telegram и push-уведомлением.

**Из Telegram**
Напишите боту команду /task и задачу обычными словами, например: «/task позвонить Иванову завтра в 15:00». Бот сам поймёт срок и клиента.`,
  },
  {
    title: "Telegram-бот команды",
    category: HOWTO,
    body: `Бот присылает напоминания и понимает команды:
- /today — задачи и встречи на сегодня;
- /week — план на 7 дней;
- /task — поставить задачу: «/task подготовить договор в пятницу»;
- /client — карточка клиента: «/client Ромашка»;
- /debts — кто сколько должен;
- /chats — непрочитанные сообщения клиентов;
- /help — что умеет бот.

Привязка: Настройки → Профиль → Telegram.`,
  },
  {
    title: "Разбор «Входящих»",
    category: RULES,
    body: `Во [Входящих](/inbox) собирается всё новое: письма, сообщения в Telegram, присланные файлы.

**Правило: Входящие пустые к концу дня.** Для каждой записи:
1. Привяжите к клиенту (или создайте нового).
2. Если нужно действие — поставьте задачу со сроком.
3. Если это документ — он ляжет в папку клиента.
4. Если ничего не нужно — отметьте как разобранное.`,
  },
  {
    title: "Подготовка к консультации: чек-лист",
    category: RULES,
    body: `За день до встречи:
- Посмотрите ленту клиента: последние договорённости, открытые задачи, переписку.
- Проверьте, что клиент прислал документы; если нет — напомните (шаблон «Подтверждение консультации»).
- Проверьте остаток абонемента или выставлен ли счёт.

После встречи (в тот же день):
- Отметьте консультацию проведённой и заполните итоги.
- Поставьте задачи на следующие шаги со сроками.
- Отправьте клиенту письмо «Итоги консультации».`,
  },
  {
    title: "Работа с персональными данными клиентов",
    category: RULES,
    body: `- Рюрик — внутренняя система, доступ только у сотрудников компании.
- Не пересылайте документы клиентов в личные мессенджеры и почту; храните их в папке клиента.
- Каждый сотрудник видит клиентов в пределах своих прав; доступ выдаёт администратор.
- Удалённые документы сначала попадают в корзину; окончательное удаление необратимо.
- Резервные копии делаются автоматически каждую ночь (Настройки → Резервные копии).`,
  },
];

export type StarterResult = { types: number; services: number; dictionary: number; articles: number };

export async function seedStarter(userId: string | null): Promise<StarterResult> {
  const out: StarterResult = { types: 0, services: 0, dictionary: 0, articles: 0 };
  await db.transaction(async (tx) => {
    const haveTypes = new Set((await tx.select({ n: consultationType.name }).from(consultationType)).map((r) => r.n.toLowerCase()));
    let pos = haveTypes.size;
    for (const t of STARTER_TYPES) {
      if (haveTypes.has(t.name.toLowerCase())) continue;
      await tx.insert(consultationType).values({ name: t.name, durationMin: t.durationMin, price: "0", position: pos++, createdBy: userId });
      out.types++;
    }
    const haveServices = new Set((await tx.select({ n: product.name }).from(product).where(isNull(product.deletedAt))).map((r) => r.n.toLowerCase()));
    for (const s of STARTER_SERVICES) {
      if (haveServices.has(s.name.toLowerCase())) continue;
      await tx.insert(product).values({ name: s.name, kind: "service", unit: s.unit, price: "0", description: s.description, createdBy: userId });
      out.services++;
    }
    for (const d of STARTER_DICTIONARIES) {
      const have = await tx.select({ v: dictionaryItem.value }).from(dictionaryItem).where(eq(dictionaryItem.dictionary, d.dictionary));
      const set = new Set(have.map((r) => r.v.toLowerCase()));
      let p = have.length;
      for (const v of d.values) {
        if (set.has(v.toLowerCase())) continue;
        await tx.insert(dictionaryItem).values({ dictionary: d.dictionary, value: v, position: p++ });
        out.dictionary++;
      }
    }
    for (const a of STARTER_ARTICLES) {
      const [exists] = await tx.select({ id: knowledgeArticle.id }).from(knowledgeArticle)
        .where(and(eq(knowledgeArticle.title, a.title)));
      if (exists) continue;
      await tx.insert(knowledgeArticle).values({ title: a.title, category: a.category, body: a.body, pinned: !!a.pinned, createdBy: userId, updatedBy: userId });
      out.articles++;
    }
  });
  return out;
}
