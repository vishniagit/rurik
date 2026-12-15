import type { Message } from "grammy/types";
import { describe, expect, it } from "vitest";
import { isTelegramGroupItem, newerGroupEdit, telegramGroupInput } from "@/lib/telegram/group-intake";

const groupId = "-1001234567890";
const message: Message = {
  message_id: 16,
  date: 1_798_900_000,
  chat: { id: Number(groupId), type: "supergroup", title: "Проекты" },
  from: { id: 23, is_bot: false, first_name: "Анна", last_name: "Соколова" },
  text: "Согласовали смету.\nОтправить до пятницы.",
};

describe("Telegram group intake", () => {
  it("preserves the group, author and stable Telegram message reference", () => {
    const item = telegramGroupInput(message, [groupId]);
    expect(item).toEqual({
      source: "telegram",
      sourceRef: `group:${groupId}:16`,
      title: "Согласовали смету.",
      body: message.text,
      groupMessage: { group: "Проекты", sent: message.date, edited: 0, update: 0, text: message.text },
      fromLabel: "Проекты · Анна Соколова",
    });
    expect(isTelegramGroupItem(item!)).toBe(true);
    expect(isTelegramGroupItem({ source: "telegram", sourceRef: "23:16" })).toBe(false);
  });

  it("keeps all text, whitespace and emojis independently of the short title and reply context", () => {
    const text = "  " + "я".repeat(119) + "📎\n" + "с".repeat(3900) + "\n ";
    const entry = telegramGroupInput({ ...message, text, reply_to_message: { ...message, reply_to_message: undefined } }, [groupId], 15)!;
    expect(entry.title).toBe("я".repeat(119) + "📎");
    expect(entry.groupMessage.text).toBe(text);
    expect(entry.body.startsWith(text)).toBe(true);
    expect(entry.body).toContain(message.text);
  });

  it("keeps the newest group edit even with retries and edits within a second", () => {
    const first = telegramGroupInput(message, [groupId], 41)!;
    const edit = telegramGroupInput({ ...message, text: "Уточнение", edit_date: message.date + 10 }, [groupId], 42)!;
    expect(edit.sourceRef).toBe(first.sourceRef);
    expect(newerGroupEdit(null, edit.groupMessage)).toBe(true);
    expect(newerGroupEdit(first.groupMessage, edit.groupMessage)).toBe(true);
    expect(newerGroupEdit(edit.groupMessage, first.groupMessage)).toBe(false);
    expect(newerGroupEdit(edit.groupMessage, edit.groupMessage)).toBe(false);
    expect(newerGroupEdit(edit.groupMessage, { ...edit.groupMessage, update: 43 })).toBe(true);
    expect(newerGroupEdit(edit.groupMessage, { ...edit.groupMessage, edited: message.date, update: 44 })).toBe(false);
  });

  it("ignores unlisted groups, private messages, commands and bots", () => {
    expect(telegramGroupInput(message, [])).toBeNull();
    expect(
      telegramGroupInput({ ...message, chat: { id: 23, type: "private", first_name: "Анна" } }, ["23"]),
    ).toBeNull();
    expect(
      telegramGroupInput({ ...message, text: "/today", entities: [{ type: "bot_command", offset: 0, length: 6 }] }, [
        groupId,
      ]),
    ).toBeNull();
    expect(telegramGroupInput({ ...message, from: { id: 42, is_bot: true, first_name: "Бот" } }, [groupId])).toBeNull();
  });

  it("collects captions and uses the sender chat for anonymous posts", () => {
    const input = {
      ...message,
      text: undefined,
      caption: "Смета к обсуждению",
      sender_chat: message.chat,
      from: { id: 42, is_bot: true, first_name: "GroupAnonymousBot" },
    };
    expect(telegramGroupInput(input, [groupId])).toMatchObject({ body: input.caption, fromLabel: "Проекты · Проекты" });
    expect(telegramGroupInput({ ...input, caption: undefined }, [groupId])).toBeNull();
  });
});
