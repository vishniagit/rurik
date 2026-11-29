// Who may open the site. Plain JavaScript: the web server (server.mjs) and the app use the same rule.
import { BlockList, isIP } from "node:net";

/** @typedef {{ mode: "any" | "local" | "list", allow: string[] }} NetworkPolicy */

/** Home and office networks, VPNs and the computer itself. */
const LOCAL = ["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "::1/128", "fc00::/7", "fe80::/10"];

/** @param {string} ip «::ffff:192.168.1.5» → «192.168.1.5» */
export function normalizeIp(ip) {
  return ip.trim().replace(/%.*$/, "").replace(/^::ffff:(?=\d+\.)/i, "");
}

/** @param {string} ip */
export function isLoopback(ip) {
  const a = normalizeIp(ip);
  return a === "::1" || (isIP(a) === 4 && a.startsWith("127."));
}

/**
 * «192.168.1.0/24» or a single address. Null when it is neither.
 * @param {string} entry
 */
export function parseEntry(entry) {
  const [address, bits, extra] = entry.trim().split("/");
  const version = isIP(address ?? "");
  if (!version || extra !== undefined) return null;
  const max = version === 4 ? 32 : 128;
  const prefix = bits === undefined ? max : /^\d{1,3}$/.test(bits) ? Number(bits) : -1;
  if (prefix < 0 || prefix > max) return null;
  return { address, prefix, family: /** @type {"ipv4" | "ipv6"} */ (version === 4 ? "ipv4" : "ipv6") };
}

/**
 * @param {string} ip the visitor's address
 * @param {NetworkPolicy} policy
 */
export function isAllowed(ip, policy) {
  const address = normalizeIp(ip);
  const version = isIP(address);
  if (!version) return false;
  // The computer itself is never locked out (self-checks, a proxy, recovery).
  if (isLoopback(address) || policy.mode === "any") return true;
  const list = new BlockList();
  for (const entry of policy.mode === "local" ? LOCAL : policy.allow) {
    const p = parseEntry(entry);
    if (p) list.addSubnet(p.address, p.prefix, p.family);
  }
  return list.check(address, version === 4 ? "ipv4" : "ipv6");
}
