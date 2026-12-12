import { hostname, networkInterfaces } from "node:os";

export type Address = { ip: string; url: string; kind: "lan" | "vpn"; device: string };

const port = () => Number(process.env.PORT || 3000);
const VIRTUAL = /^(lo|docker|br-|veth|virbr|vmnet|zt)/;
const VPN = /^(wg|tun|tap|tailscale|ppp)/;

/** Addresses at which other computers reach this one right now. */
export function siteAddresses(): Address[] {
  let interfaces: ReturnType<typeof networkInterfaces>;
  try {
    interfaces = networkInterfaces();
  } catch {
    // Some restricted services can listen for HTTP but cannot enumerate network adapters.
    return [];
  }
  return Object.entries(interfaces).flatMap(([device, list]) =>
    VIRTUAL.test(device) ? [] : (list ?? [])
      .filter((a) => a.family === "IPv4" && !a.internal && !a.address.startsWith("169.254."))
      .map((a) => ({ ip: a.address, url: `http://${a.address}:${port()}`, kind: VPN.test(device) ? ("vpn" as const) : ("lan" as const), device })),
  );
}

/** The name that keeps working when the address changes (mDNS, «имя.local»). */
export const localName = () => `http://${hostname().toLowerCase().replace(/\.local$/, "")}.local:${port()}`;

/** Hosts by which this computer may honestly be opened: addresses, «localhost», «*.local», its own name. */
export function isOwnHost(host: string) {
  const name = host.toLowerCase().replace(/:\d+$/, "").replace(/^\[|\]$/g, "");
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(name) || name.includes(":") || name === "localhost" || name.endsWith(".local") || name === hostname().toLowerCase();
}
