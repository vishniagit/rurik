import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

describe("caddyConfig", () => {
  it("proxies only the given host to the app and uses Cloudflare DNS-01", async () => {
    const { caddyConfig } = await import("@/lib/integrations/domain");
    const c = caddyConfig("ryurik.example.ru", "cf-token");
    const route = c.apps.http.servers.ryurik.routes[0];
    expect(route.match[0].host).toEqual(["ryurik.example.ru"]);
    expect(route.handle[0]).toMatchObject({ handler: "reverse_proxy", upstreams: [{ dial: "127.0.0.1:3000" }] });
    const policy = c.apps.tls.automation.policies[0];
    expect(policy.subjects).toEqual(["ryurik.example.ru"]);
    expect(policy.issuers[0].challenges.dns.provider).toEqual({ name: "cloudflare", api_token: "cf-token" });
    expect(c.admin.listen).toBe("127.0.0.1:2019");
  });
});
