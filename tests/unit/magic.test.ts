import { expect, it } from "vitest";
import { dueBucket } from "@/app/m/dates";
import { parseMagic, resolvePerson } from "@/lib/magic";
import { parseTaskText } from "@/lib/ru-date";
import { groupPermalink, telegramGroupInput } from "@/lib/telegram/group-intake";

const now = new Date("2026-12-12T12:00:00+03:00");
const users = [
  { id: "me", name: "Денис Тест" },
  { id: "and", name: "Андрей Тест" },
];
const parse = (s: string) => parseMagic(s, users, [], "me", "", now);

it("distinguishes today's late timed work from date-only work", () => {
  const due = new Date(+now - 60000);
  expect(dueBucket(due, "2026-12-12", true, now)).toBe("overdue");
  expect(dueBucket(due, "2026-12-12", false, now)).toBe("today");
  expect(dueBucket(now, "2026-12-12", true, now)).toBe("today");
});
it("separates three instructions without mixing dates and people", () => {
  const rows = parse(
    "Андрею завтра до 14:00 подготовить КП, а мне в пятницу в 10:00 позвонить клиенту, а на понедельник назначить совещание.",
  );
  expect(rows).toMatchObject([
    { kind: "task", assignee: "and", date: "2026-12-13", time: "14:00", title: "Подготовить КП" },
    { kind: "task", assignee: "me", date: "2026-12-18", time: "10:00", title: "Позвонить клиенту" },
    { kind: "event", date: "2026-12-14", time: "", title: "Совещание" },
  ]);
});
it("delegates only to an unambiguous colleague", () => {
  expect(parse("Поставь Андрею задачу до пятницы проверить договор")[0]).toMatchObject({
    title: "Проверить договор",
    assignee: "and",
    date: "2026-12-18",
  });
  expect(parse("Позвонить Андрею завтра в 15:00")[0].assignee).toBe("me");
  expect(resolvePerson("Андрею", [...users, { id: "x", name: "Андрей Второй" }], "me")).toBe("");
  expect(parse("Поручи Максиму подготовить смету")[0].assignee).toBe("");
});
it("understands oral times and midnight in Moscow", () => {
  expect(parse("Напомни через два часа позвонить Яне")[0]).toMatchObject({ time: "14:00", title: "Позвонить Яне" });
  expect(parse("Завтра в три часа дня отправить счёт")[0]).toMatchObject({ time: "15:00", title: "Отправить счёт" });
  expect(parse("В понедельник в 10 обсудить смету")[0].time).toBe("10:00");
  expect(parseTaskText("через 30 минут ответить", new Date("2026-12-12T23:50:00+03:00"))).toMatchObject({
    date: "2026-12-13",
    time: "00:20",
  });
});
it("carries a client context for notes", () => {
  expect(parseMagic("Заметка: ждут смету", users, [], "me", "c", now)[0]).toMatchObject({
    kind: "note",
    clientId: "c",
    title: "Ждут смету",
  });
});
it("quotes only a reply from the same chat and links to the original", () => {
  const chat = { type: "supergroup" as const, id: -100123456, title: "Тест" };
  const reply = { reply_to_message: undefined, chat, message_id: 7, date: 123, text: "Решение принято" };
  const msg = { chat, message_id: 8, date: 124, text: "Зафиксировать", reply_to_message: reply };
  expect(telegramGroupInput(msg, [String(chat.id)])?.body).toContain(reply.text);
  expect(telegramGroupInput({ ...msg, reply_to_message: { ...reply, chat: { ...chat, id: -1 } } }, [String(chat.id)])?.body).toBe(
    msg.text,
  );
  expect(groupPermalink("group:-100123456:8")).toBe("https://t.me/c/123456/8");
  expect(groupPermalink("group:-123:8")).toBeNull();
});
