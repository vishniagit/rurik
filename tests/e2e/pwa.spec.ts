import { expect, test } from "@playwright/test";

test("manifest is served and installable-shaped", async ({ request }) => {
  const res = await request.get("/manifest.webmanifest");
  expect(res.ok()).toBe(true);
  const m = await res.json();
  expect(m.name).toBe("Рюрик");
  expect(m.display).toBe("standalone");
  expect(m.lang).toBe("ru");
  const sizes = m.icons.map((i: { sizes: string }) => i.sizes);
  expect(sizes).toEqual(expect.arrayContaining(["192x192", "512x512"]));
  expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
  for (const icon of m.icons) expect((await request.get(icon.src)).ok()).toBe(true);
});

test("service worker script and offline page are public", async ({ request, page }) => {
  const sw = await request.get("/sw.js");
  expect(sw.ok()).toBe(true);
  expect(sw.headers()["cache-control"]).toContain("no-cache");
  await page.goto("/offline");
  await expect(page.getByRole("heading", { name: "Нет соединения" })).toBeVisible();
});

test("service worker registers and serves /offline when the network drops", async ({ page, context }) => {
  await page.goto("/login");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.goto("/clients").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "Нет соединения" })).toBeVisible();
  await context.setOffline(false);
});
