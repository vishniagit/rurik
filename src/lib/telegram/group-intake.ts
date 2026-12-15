import type { Message } from "grammy/types";

const GROUP_PREFIX = "group:";

export function isTelegramGroupItem(item: { source: string; sourceRef?: string | null }) {
  return item.source === "telegram" && !!item.sourceRef?.startsWith(GROUP_PREFIX);
}

export type GroupMessageInfo = {
  group: string;
  sent: number;
  edited: number;
  update: number;
  text: string;
};

export function newerGroupEdit(previous: GroupMessageInfo | null, next: GroupMessageInfo) {
  if (!next.edited) return false;
  return (
    !previous || next.edited > previous.edited || (next.edited === previous.edited && next.update > previous.update)
  );
}

export function telegramGroupInput(message: Message, allowedIds: string[], update = 0) {
  const { chat } = message;
  if ((chat.type !== "group" && chat.type !== "supergroup") || !allowedIds.includes(String(chat.id))) return null;
  if (message.from?.is_bot && !message.sender_chat) return null;

  const body = message.text ?? message.caption;
  const entities = message.text !== undefined ? message.entities : message.caption_entities;
  if (!body?.trim() || entities?.some((entity) => entity.type === "bot_command" && entity.offset === 0)) return null;

  const author =
    message.sender_chat?.title ?? [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ");
  const reply = message.reply_to_message;
  const quote = reply?.chat.id === chat.id ? (reply.text ?? reply.caption)?.trim() : "";
  return {
    source: "telegram" as const,
    sourceRef: `${GROUP_PREFIX}${chat.id}:${message.message_id}`,
    groupMessage: { group: chat.title, sent: message.date, edited: message.edit_date ?? 0, update, text: body },
    title: Array.from(body.trim().split("\n")[0]).slice(0, 120).join(""),
    body: quote
      ? `${body}\n\nВ ответ на сообщение №${reply!.message_id} (контекст, не новое поручение):\n${quote}`
      : body,
    fromLabel: author ? `${chat.title} · ${author}` : chat.title,
  };
}

export function groupPermalink(ref?: string | null) {
  const m = ref?.match(/^group:-100(\d+):(\d+)$/);
  return m ? `https://t.me/c/${m[1]}/${m[2]}` : null;
}
