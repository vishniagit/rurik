import "server-only";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { consultationType, mailAccount, product, user } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";

export type LaunchItem = { id: string; title: string; hint: string; href?: string; done: boolean; command?: string };

/**
 * Will the WireGuard VPN come back after a reboot? Either systemd brings the tunnel up (wg-quick@<iface> enabled —
 * NetworkManager then only mirrors it as an «external» profile with autoconnect=no), or NetworkManager does
 * (a saved profile with autoconnect=yes). Read-only; null when there is no NetworkManager (other machines, tests).
 */
async function vpnAutostart(): Promise<{ ok: boolean; fix?: string } | null> {
  const { execFile } = await import("node:child_process");
  const run = (cmd: string, args: string[]) => new Promise<string | null>((resolve) =>
    execFile(cmd, args, { timeout: 3000 }, (err, stdout) => resolve(err ? (stdout || null) : stdout)));
  const out = await run("nmcli", ["-t", "-f", "NAME,UUID,AUTOCONNECT,DEVICE,TYPE", "con", "show"]);
  if (out === null) return null;
  const wg = out.split("\n").map((l) => l.split(":")).filter((f) => f[4] === "wireguard").map(([name, uuid, auto, device]) => ({ name, uuid, auto: auto === "yes", device }));
  const active = wg.filter((w) => w.device);
  if (!active.length) return wg.length ? { ok: false } : null;
  for (const a of active) {
    const enabled = (await run("systemctl", ["is-enabled", `wg-quick@${a.device}`]))?.trim();
    if (enabled === "enabled") return { ok: true };
  }
  if (active.every((w) => w.auto)) return { ok: true };
  return { ok: false, fix: `sudo systemctl enable wg-quick@${active[0].device}` };
}

/**
 * «Запуск системы»: what still has to be set up before the team works in Рюрик for real. Each item reads the live
 * state, so it ticks itself off as soon as the thing is done.
 */
export async function launchChecklist(me: { id: string }): Promise<{ items: LaunchItem[]; dismissed: boolean }> {
  const [company, telegram, offsite, network, onboarding, [types], [services], [mail], [team], [self]] = await Promise.all([
    getSetting("company"), getSetting("telegram"), getSetting("offsite"), getSetting("network"), getSetting("onboarding"),
    db.select({ zero: count() }).from(consultationType).where(and(eq(consultationType.active, true), eq(consultationType.price, "0"))),
    db.select({ zero: count() }).from(product).where(and(eq(product.isActive, true), isNull(product.deletedAt), eq(product.price, "0"))),
    db.select({ n: count() }).from(mailAccount),
    db.select({ n: count() }).from(user).where(ne(user.id, me.id)),
    db.select({ twoFactor: user.twoFactorEnabled }).from(user).where(eq(user.id, me.id)),
  ]);
  const { demoState } = await import("@/server/content/demo");
  const [demo, vpn] = await Promise.all([demoState(), vpnAutostart()]);
  const c = company.value;
  const items: LaunchItem[] = [
    { id: "company", title: "Реквизиты компании", hint: "Без них счета, акты и договоры выйдут пустыми", href: "/settings/company", done: !!(c.name && c.inn && c.account && c.bic) },
    { id: "prices", title: "Цены консультаций и услуг", hint: types.zero + services.zero ? `Без цены: ${types.zero} видов консультаций и ${services.zero} услуг` : "Цены указаны", href: types.zero ? "/settings/crm" : "/billing/products", done: types.zero + services.zero === 0 },
    { id: "security", title: "Двухфакторный вход для вас", hint: "Код из приложения на телефоне в дополнение к паролю", href: "/settings/security", done: !!self?.twoFactor },
    { id: "offsite", title: "Копия вне этого компьютера", hint: "Ночные копии сейчас лежат на том же диске, что и сайт", href: "/settings/backups", done: offsite.value.enabled && !!offsite.secret.resticPassword },
    { id: "telegram", title: "Telegram-бот", hint: "Напоминания о задачах и встречах, вход и оповещения о сбоях", href: "/settings/integrations", done: !!telegram.secret.token },
    { id: "mail", title: "Почтовый ящик", hint: "Письма клиентов попадут во «Входящие» и в карточки", href: "/settings/mail", done: mail.n > 0 },
    { id: "team", title: "Сотрудники", hint: "Пригласите команду и выдайте роли", href: "/settings/users", done: team.n > 0 },
    ...(vpn ? [{ id: "vpn", title: "VPN включается сам после перезагрузки", hint: vpn.ok ? "Профиль VPN подключается автоматически" : vpn.fix ? "Иначе после перезагрузки компьютера сайт будет недоступен через VPN, пока его не подключат вручную. Выполните на этом компьютере:" : "VPN на этом компьютере сейчас не подключён", done: vpn.ok, command: vpn.fix }] : []),
    { id: "network", title: "Доступ только из офиса и VPN", hint: "Сейчас сайт открыт для любого адреса", href: "/settings/network", done: network.value.mode !== "any" },
    { id: "demo", title: "Удалить пример клиентов", hint: "Когда команда посмотрит систему — одной кнопкой", href: "/settings/import", done: !demo.present },
  ];
  return { items, dismissed: !!onboarding.value.dismissed };
}
