import "server-only";
import { and, count, eq, isNull, ne } from "drizzle-orm";
import { db } from "@/db";
import { consultationType, mailAccount, product, user } from "@/db/schema";
import { getSetting } from "@/lib/settings/store";

export type LaunchItem = { id: string; title: string; hint: string; href?: string; done: boolean; command?: string };

/**
 * Will the WireGuard VPN come back after a reboot? The connection in use must have autoconnect=yes. Read-only nmcli;
 * null when NetworkManager is not there (other machines, tests).
 */
async function vpnAutostart(): Promise<{ ok: boolean; fix?: string } | null> {
  const { execFile } = await import("node:child_process");
  const out = await new Promise<string | null>((resolve) =>
    execFile("nmcli", ["-t", "-f", "NAME,UUID,AUTOCONNECT,DEVICE,TYPE", "con", "show"], { timeout: 3000 }, (err, stdout) => resolve(err ? null : stdout)));
  if (out === null) return null;
  const wg = out.split("\n").map((l) => l.split(":")).filter((f) => f[4] === "wireguard").map(([name, uuid, auto, device]) => ({ name, uuid, auto: auto === "yes", active: !!device }));
  const active = wg.filter((w) => w.active);
  if (!active.length) return wg.length ? { ok: false } : null;
  const off = active.filter((w) => !w.auto);
  if (!off.length) return { ok: true };
  const dupes = wg.filter((w) => !w.active && w.name === off[0].name);
  return {
    ok: false,
    fix: [`sudo nmcli connection modify ${off[0].uuid} connection.autoconnect yes`, ...dupes.map((d) => `sudo nmcli connection delete ${d.uuid}`)].join(" && "),
  };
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
