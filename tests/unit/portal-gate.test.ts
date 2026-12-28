import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { portalPath } from "@/lib/portal.mjs";
import { createPortalGate } from "@/server/director/portal-gate.mjs";

const taskMethods = ["saveTask", "toggleTask", "setTaskMeta", "editTaskBasics", "moveTaskTo", "deleteTask", "acknowledgeTask", "acceptTaskWork", "finishTaskWithResult", "returnTaskWork", "nudgeTask"];
let dist = "";
beforeAll(() => {
  dist = mkdtempSync(join(tmpdir(), "rurik-gate-"));
  mkdirSync(join(dist, "server"));
  const node = Object.fromEntries(taskMethods.map((exportedName) => [exportedName, { exportedName, filename: "src/server/crm-actions.ts" }]));
  writeFileSync(join(dist, "server/server-reference-manifest.json"), JSON.stringify({ node }));
});
afterAll(() => rmSync(dist, { recursive: true, force: true }));
afterEach(() => vi.unstubAllEnvs());

function visit(surface: string, url: string, method = "GET") {
  vi.stubEnv("RURIK_SURFACE", surface);
  vi.stubEnv("APP_URL", "https://cabinet.test");
  const req = { url, method, headers: {} };
  const res = { status: 200, headers: {} as Record<string, string>, writeHead(status: number, headers: Record<string, string>) { this.status = status; this.headers = headers; }, end() {} };
  const passed = createPortalGate(dist)(req, res);
  return { passed, url: req.url, status: res.status, location: res.headers.location };
}

it("кабинет отдаёт свой манифест вместо манифеста CRM", () => {
  for (const file of ["/manifest.webmanifest", "/leader.webmanifest"])
    expect(visit("director", file)).toMatchObject({ passed: true, url: "/director.webmanifest" });
  expect(visit("crm", "/manifest.webmanifest")).toMatchObject({ passed: true, url: "/manifest.webmanifest" });
});

it("все адреса манифеста кабинета открываются в кабинете", () => {
  const m = JSON.parse(readFileSync("public/director.webmanifest", "utf8"));
  vi.stubEnv("RURIK_SURFACE", "director");
  const urls = [m.start_url, ...m.shortcuts.map((s: { url: string }) => s.url), ...m.icons.map((i: { src: string }) => i.src)];
  for (const url of urls) expect(portalPath(url.split("?")[0]), url).toBe(true);
});

it("уже установленный значок с адресом /dashboard ведёт в кабинет, остальной CRM закрыт", () => {
  expect(visit("director", "/dashboard")).toMatchObject({ passed: false, status: 307, location: "/m" });
  expect(visit("director", "/dashboard", "POST").status).toBe(404);
  expect(visit("director", "/clients").status).toBe(404);
  expect(visit("crm", "/dashboard").passed).toBe(true);
});

it("просмотр чужого кабинета открыт только на чтение и только на адресе кабинета", () => {
  expect(visit("director", "/m/observe").passed).toBe(true);
  expect(visit("director", "/api/director/observe?owner=a").passed).toBe(true);
  expect(visit("crm", "/api/director/observe").status).toBe(404);
  expect(visit("director", "/m/observe", "POST").status).toBe(403);
});
