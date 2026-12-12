import type { Message } from "grammy/types";

const GROUP_PREFIX = "group:";

export function isTelegramGroupItem(item: { source: string; sourceRef?: string | null }) {
  return item.source === "telegram" && !!item.sourceRef?.startsWith(GROUP_PREFIX);
}

export function telegramGroupInput(message: Message, allowedIds: string[]) {
  const { chat } = message;
  if ((chat.type !== "group" && chat.type !== "supergroup") || !allowedIds.includes(String(chat.id))) return null;
  if (message.from?.is_bot && !message.sender_chat) return null;

  const body = (message.text ?? message.caption)?.trim();
  const entities = message.text !== undefined ? message.entities : message.caption_entities;
  if (!body || entities?.some((entity) => entity.type === "bot_command" && entity.offset === 0)) return null;

  const author = message.sender_chat?.title
    ?? [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ");
  const reply=message.reply_to_message;
  const quote=reply?.chat.id===chat.id ? (reply.text??reply.caption)?.trim().slice(0,1200) : "";
  return {
    source: "telegram" as const,
    sourceRef: `${GROUP_PREFIX}${chat.id}:${message.message_id}`,
    title: body.split("\n")[0].slice(0, 120),
    body: quote ? `${body}\n\nВ ответ на сообщение №${reply!.message_id} (контекст, не новое поручение):\n${quote}` : body,
    fromLabel: author ? `${chat.title} · ${author}` : chat.title,
  };
}

export function groupPermalink(ref?:string|null){
  const m=ref?.match(/^group:-100(\d+):(\d+)$/);
  return m?`https://t.me/c/${m[1]}/${m[2]}`:null;
}
