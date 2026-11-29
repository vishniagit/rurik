import "server-only";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { listChats } from "@/server/clientbot/queries";
import { ownerScope } from "@/server/scope";

export async function chatListData(sp: Record<string, string | string[] | undefined>) {
  const me = await requireUser();
  const box = typeof sp.box === "string" && ["mine", "closed", "all"].includes(sp.box) ? sp.box : "open";
  const scopeOwner = await ownerScope(me);
  const [chats, bot] = await Promise.all([listChats({ box, meId: me.id, scopeOwner }), getSetting("clientBot")]);
  return {
    me, box, scopeOwner,
    configured: !!bot.secret.token && bot.value.enabled, botUsername: bot.value.botUsername ?? null,
    chats: chats.map((c) => ({ ...c, lastMessageAt: c.lastMessageAt.toISOString() })),
  };
}
