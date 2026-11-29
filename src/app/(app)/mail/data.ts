import "server-only";
import { requireUser } from "@/lib/auth/session";
import { getSetting } from "@/lib/settings/store";
import { clientOptions } from "@/server/crm";
import { listThreads, mailAccountsForUser, type ThreadFilters } from "@/server/mail/queries";
import { visibleAccountIds } from "@/server/mail/access";

export async function mailListData(sp: Record<string, string | string[] | undefined>) {
  const me = await requireUser();
  const s = (v: unknown) => (typeof v === "string" && v ? v : undefined);
  const boxParam = String(sp.box);
  const box = (["inbox", "sent", "all", "unread", "open", "mine"].includes(boxParam) ? boxParam : "inbox") as ThreadFilters["box"];
  const accountIds = await visibleAccountIds(me);
  const filters = { box, account: s(sp.account), q: s(sp.q), accountIds, meId: me.id };
  const { scheduledFor } = await import("@/server/mail/workflow");
  const [threads, accounts, settings, clients, scheduled] = await Promise.all([
    boxParam === "scheduled" ? Promise.resolve([]) : listThreads(filters), mailAccountsForUser(me.id), getSetting("mail"), clientOptions(), scheduledFor(me.id),
  ]);
  return {
    me,
    accountIds,
    filters: { box: boxParam === "scheduled" ? "scheduled" : filters.box, account: filters.account, q: filters.q },
    scheduled: scheduled.map((o) => ({ id: o.id, subject: o.payload.subject, to: o.payload.to.map((a) => a.address).join(", "), sendAt: o.sendAt.toISOString(), status: o.status, error: o.error })),
    accounts: accounts.map((a) => ({ id: a.id, email: a.email })),
    allowRemote: settings.value.loadRemoteImages,
    clients,
    threads: threads.map((t) => ({ ...t, lastMessageAt: t.lastMessageAt.toISOString() })),
  };
}
