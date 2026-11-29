import "server-only";
import { getSetting, setSetting } from "@/lib/settings/store";
import { escHtml } from "@/lib/html";
import { siteAddresses } from "./addresses";

/** After a move or a new router the address changes: remember it and tell the admins the new one. */
export async function networkWatch() {
  const now = siteAddresses().filter((a) => a.kind === "lan").map((a) => a.url).sort();
  if (!now.length) return { changed: false };
  const before = (await getSetting("netstate")).value.addresses;
  if (before.join() === now.join()) return { changed: false };
  await setSetting("netstate", { addresses: now }, {}, null);
  // The very first run only remembers.
  if (before.length) {
    const { notifyUsers, adminIds } = await import("@/server/notify");
    await notifyUsers(await adminIds(), "assigned", `📡 Адрес Рюрика в локальной сети изменился: ${now.map(escHtml).join(", ")} (был ${before.map(escHtml).join(", ")})`, "/settings/network");
  }
  return { changed: true };
}
