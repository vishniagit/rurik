import "server-only";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { listInbox, type InboxView } from "@/server/inbox/queries";
import { visibleAccountIds } from "@/server/mail/access";

export async function inboxListData(sp: Record<string, string | string[] | undefined>) {
  const me = await requireUser();
  const view = (["new", "done", "dismissed"].includes(String(sp.view)) ? sp.view : "new") as InboxView;
  const accountIds = await visibleAccountIds(me);
  const [items, ai] = await Promise.all([listInbox(view, accountIds), getSetting("ai")]);
  return {
    accountIds,
    view,
    canWrite: me.role !== "observer",
    aiReady: !!ai.secret.apiKey && ai.value.enabled,
    items: items.map((i) => ({ ...i, createdAt: i.createdAt.toISOString(), ai: i.ai as { summary?: string; category?: string; urgency?: string; client?: { match: string; confidence: number } } | null })),
  };
}
