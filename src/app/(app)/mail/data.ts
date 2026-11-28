import "server-only";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { clientOptions } from "@/server/crm";
import { listThreads, mailAccountsForUser, type ThreadFilters } from "@/server/mail/queries";
import { visibleAccountIds } from "@/server/mail/access";

export async function mailListData(sp: Record<string, string | string[] | undefined>) {
  const me = await requireUser();
  const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const box = (["inbox", "sent", "all", "unread"].includes(String(sp.box)) ? sp.box : "inbox") as ThreadFilters["box"];
  const accountIds = await visibleAccountIds(me);
  const filters = { box, account: s(sp.account), q: s(sp.q), accountIds };
  const [threads, accounts, settings, clients] = await Promise.all([listThreads(filters), mailAccountsForUser(me.id), getSetting("mail"), clientOptions()]);
  return {
    me,
    accountIds,
    filters: { box: filters.box, account: filters.account, q: filters.q },
    accounts: accounts.map((a) => ({ id: a.id, email: a.email })),
    allowRemote: settings.value.loadRemoteImages,
    clients,
    threads: threads.map((t) => ({ ...t, lastMessageAt: t.lastMessageAt.toISOString() })),
  };
}
