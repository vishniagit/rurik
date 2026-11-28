import "server-only";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { httpFetch, networkErrorMessage } from "./http";

const CF = "https://api.cloudflare.com/client/v4";
const CADDY_ADMIN = process.env.CADDY_ADMIN_URL ?? "http://127.0.0.1:2019";
const APP_UPSTREAM = process.env.APP_UPSTREAM ?? "127.0.0.1:3000";


type CfResp<T> = { success: boolean; result: T; errors?: { code: number; message: string }[] };
type Result = { ok: boolean; message: string };

async function cf<T>(token: string, path: string, init: { method?: string; body?: unknown } = {}): Promise<CfResp<T>> {
  const res = await httpFetch(`${CF}${path}`, {
    method: init.method ?? "GET",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  return (await res.json()) as CfResp<T>;
}

function cfErr(r: CfResp<unknown>): string {
  return r.errors?.map((e) => e.message).join("; ") || "неизвестная ошибка";
}

/** Verify the token, find the zone and point an A record (DNS only, not proxied) at the VPN address. */
export async function ensureDnsRecord(token: string, domain: string, ip: string): Promise<Result & { zoneName?: string; recordId?: string }> {
  try {
    const verify = await cf<{ status: string }>(token, "/user/tokens/verify");
    if (!verify.success || verify.result?.status !== "active") return { ok: false, message: "Cloudflare не принял токен." };

    const zones = await cf<{ id: string; name: string }[]>(token, "/zones?per_page=50&status=active");
    if (!zones.success) return { ok: false, message: `Не удалось получить зоны: ${cfErr(zones)}. Нужны права Zone → Zone: Read.` };
    const zone = zones.result
      .filter((z) => domain === z.name || domain.endsWith(`.${z.name}`))
      .sort((a, b) => b.name.length - a.name.length)[0];
    if (!zone) return { ok: false, message: `Зона для ${domain} не найдена в этом аккаунте Cloudflare (или у токена нет к ней доступа).` };

    const existing = await cf<{ id: string; type: string; content: string }[]>(token, `/zones/${zone.id}/dns_records?name=${encodeURIComponent(domain)}`);
    if (!existing.success) return { ok: false, message: `Не удалось прочитать DNS: ${cfErr(existing)}` };
    const conflict = existing.result.find((r) => r.type === "CNAME" || r.type === "AAAA");
    if (conflict) return { ok: false, message: `У ${domain} уже есть запись ${conflict.type} — удалите её в Cloudflare или выберите другое имя.` };

    const body = { type: "A", name: domain, content: ip, ttl: 300, proxied: false, comment: "Рюрик — доступ только через VPN" };
    const a = existing.result.find((r) => r.type === "A");
    const saved = a
      ? await cf<{ id: string }>(token, `/zones/${zone.id}/dns_records/${a.id}`, { method: "PUT", body })
      : await cf<{ id: string }>(token, `/zones/${zone.id}/dns_records`, { method: "POST", body });
    if (!saved.success) return { ok: false, message: `Не удалось записать DNS: ${cfErr(saved)}. Нужны права Zone → DNS: Edit.` };
    return { ok: true, zoneName: zone.name, recordId: saved.result.id, message: `DNS: ${domain} → ${ip} (без проксирования Cloudflare).` };
  } catch (e) {
    return { ok: false, message: networkErrorMessage(e, "api.cloudflare.com") };
  }
}

export function caddyConfig(domain: string, token: string) {
  return {
    admin: { listen: "127.0.0.1:2019", origins: ["127.0.0.1:2019", "localhost:2019"] },
    apps: {
      http: {
        servers: {
          ryurik: {
            listen: [":443"],
            routes: [
              {
                match: [{ host: [domain] }],
                handle: [{ handler: "reverse_proxy", upstreams: [{ dial: APP_UPSTREAM }] }],
                terminal: true,
              },
            ],
          },
        },
      },
      tls: {
        automation: {
          policies: [
            {
              subjects: [domain],
              issuers: [{ module: "acme", challenges: { dns: { provider: { name: "cloudflare", api_token: token } } } }],
            },
          ],
        },
      },
    },
  };
}

export async function applyCaddy(domain: string, token: string): Promise<Result> {
  try {
    const res = await httpFetch(`${CADDY_ADMIN}/load`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(caddyConfig(domain, token)),
    }, { timeoutMs: 20_000 });
    if (!res.ok) return { ok: false, message: `Caddy не принял настройки: ${(await res.text()).slice(0, 300)}` };
    return { ok: true, message: "Caddy настроен, сертификат запрашивается (обычно до 1–2 минут)." };
  } catch {
    return { ok: false, message: "Нет связи с Caddy (127.0.0.1:2019). Запущен ли сервис ryurik-edge?" };
  }
}

/** Is https://domain answering with a valid certificate (from this machine, through the VPN address)? */
export async function checkHttps(domain: string): Promise<Result> {
  try {
    const res = await httpFetch(`https://${domain}/login`, { redirect: "manual" }, { timeoutMs: 10_000 });
    return res.status < 500
      ? { ok: true, message: `https://${domain} работает, сертификат действителен.` }
      : { ok: false, message: `https://${domain} отвечает ошибкой ${res.status}.` };
  } catch (e) {
    const code = (e as { cause?: { code?: string } }).cause?.code ?? "";
    if (/CERT|SSL|TLS/i.test(code)) return { ok: false, message: "Сертификат ещё не выпущен — подождите минуту и проверьте снова." };
    return { ok: false, message: `https://${domain} пока не отвечает (${code || "нет соединения"}).` };
  }
}

/** Make the app use the HTTPS address (auth cookies, links) and restart it. Only meaningful under systemd. */
export async function switchAppUrl(domain: string) {
  await writeFile(join(process.cwd(), ".env.production.local"), `# Written by Рюрик settings → Домен\nAPP_URL=https://${domain}\n`, { mode: 0o600 });
  if (process.env.NODE_ENV === "production") setTimeout(() => process.exit(0), 700);
}
