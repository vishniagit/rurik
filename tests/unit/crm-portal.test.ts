import { afterEach, expect, it, vi } from "vitest";
import { loginDestination, portalPath } from "@/lib/portal.mjs";

afterEach(() => { vi.unstubAllEnvs(); });

it.each([undefined, "crm", ""])("keeps the employee site separate with RURIK_SURFACE=%s", (surface) => {
  vi.stubEnv("RURIK_SURFACE", surface);
  vi.stubEnv("RURIK_DIRECTOR_URL", "https://director.invalid");
  for (const path of ["/m", "/m/", "/m.rsc", "/m/tasks", "/settings/leader", "/leader.webmanifest",
    "/director.webmanifest", "/api/m/voice", "/api/director", "/api/director/transcript"]) {
    expect(portalPath(path), path).toBe(false);
    expect(loginDestination(path), path).toBe("/dashboard");
  }
  for (const path of ["/day", "/tasks", "/mail", "/clients", "/api/mail", "/api/inbox/voice", "/manifest.webmanifest"]) {
    expect(portalPath(path), path).toBe(true);
    expect(loginDestination(path)).toBe(path);
  }
  expect(loginDestination("/mail?folder=inbox")).toBe("/mail?folder=inbox");
  for (const path of ["/m?chat=foo", "/m#old", "/%6d/tasks", "/clients/../m", "//example.invalid", "/%ZZ"]) {
    expect(loginDestination(path)).toBe("/dashboard");
  }
});

it("keeps the separate director entry points and task bookmarks", () => {
  vi.stubEnv("RURIK_SURFACE", "director");
  for (const path of ["/m", "/m/tasks", "/api/director", "/api/director/telegram", "/director.webmanifest"]) {
    expect(portalPath(path), path).toBe(true);
  }
  expect(portalPath("/clients")).toBe(false);
  expect(loginDestination("/m/tasks")).toBe("/m/tasks");
  expect(loginDestination("/dashboard")).toBe("/m");
});
