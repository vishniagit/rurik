import { describe, expect, it } from "vitest";
import { isAllowed, parseEntry } from "@/lib/network-access.mjs";
import { isOwnHost } from "@/server/network/addresses";

describe("доступ по сети", () => {
  it("«открыт всем» пускает любой настоящий адрес", () => {
    expect(isAllowed("8.8.8.8", { mode: "any", allow: [] })).toBe(true);
    expect(isAllowed("не адрес", { mode: "any", allow: [] })).toBe(false);
  });
  it("«локальная сеть и VPN»", () => {
    const p = { mode: "local" as const, allow: [] };
    for (const ip of ["192.168.10.5", "10.77.0.2", "172.20.1.1", "::ffff:192.168.0.9", "fd00::1", "127.0.0.1"]) expect(isAllowed(ip, p), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2a00:1450::1"]) expect(isAllowed(ip, p), ip).toBe(false);
  });
  it("список адресов; сам компьютер не блокируется", () => {
    const p = { mode: "list" as const, allow: ["192.168.10.0/24", "203.0.113.7"] };
    expect(isAllowed("192.168.10.200", p)).toBe(true);
    expect(isAllowed("203.0.113.7", p)).toBe(true);
    expect(isAllowed("192.168.11.1", p)).toBe(false);
    expect(isAllowed("127.0.0.1", p)).toBe(true);
  });
  it("разбирает записи", () => {
    expect(parseEntry("10.0.0.0/8")).toMatchObject({ prefix: 8 });
    expect(parseEntry("10.0.0.1")).toMatchObject({ prefix: 32 });
    for (const bad of ["10.0.0.0/33", "office", "10.0.0.0/8/1", "10.0.0.0/x"]) expect(parseEntry(bad), bad).toBeNull();
  });
  it("своими считаются только адреса и местные имена", () => {
    for (const host of ["192.168.1.20:3000", "compdeb.local:3000", "localhost:3100", "[fd00::1]:3000"]) expect(isOwnHost(host), host).toBe(true);
    for (const host of ["evil.example", "192.168.1.20.evil.example:3000", "local.evil.ru"]) expect(isOwnHost(host), host).toBe(false);
  });
});
