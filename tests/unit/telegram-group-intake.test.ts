import type { Message } from "grammy/types";
import { describe, expect, it } from "vitest";
import { isTelegramGroupItem, telegramGroupInput } from "@/lib/telegram/group-intake";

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
      fromLabel: "Проекты · Анна Соколова",
    });
    expect(isTelegramGroupItem(item!)).toBe(true);
    expect(isTelegramGroupItem({ source: "telegram", sourceRef: "23:16" })).toBe(false);
  });

  it("ignores unlisted groups, private messages, commands and bots", () => {
    expect(telegramGroupInput(message, [])).toBeNull();
    expect(telegramGroupInput({ ...message, chat: { id: 23, type: "private", first_name: "Анна" } }, ["23"])).toBeNull();
    expect(telegramGroupInput({ ...message, text: "/today", entities: [{ type: "bot_command", offset: 0, length: 6 }] }, [groupId])).toBeNull();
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
