import { expect, request as playwrightRequest, test } from "@playwright/test";
import { ADMIN, login } from "./helpers";

// A proxy on the same computer names the visitor in X-Forwarded-For — that is how another address is played here.
const from = async (ip: string) => {
  const ctx = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3100", extraHTTPHeaders: { "x-forwarded-for": ip } });
  const status = (await ctx.get("/login")).status();
  await ctx.dispose();
  return status;
};

test("network access: addresses shown, modes enforced, no self lock-out", async ({ page }) => {
  test.setTimeout(120_000);
  await login(page);
  await page.goto("/settings/network");
  await expect(page.getByTestId("site-addresses")).toContainText(".local:3100");
  expect(await from("8.8.8.8")).toBe(200);

  await page.getByRole("radio", { name: "Только локальная сеть и VPN" }).check();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("Сохранено.", { exact: false })).toBeVisible();
  await expect.poll(() => from("8.8.8.8"), { timeout: 15_000 }).toBe(403);
  expect(await from("192.168.1.5")).toBe(200);

  await page.getByRole("radio", { name: "Только указанные адреса" }).check();
  await page.getByLabel("Разрешённые адреса и сети").fill("203.0.113.0/24");
  // Seen from an address outside the list, saving is refused.
  await page.setExtraHTTPHeaders({ "x-forwarded-for": "192.168.1.5" });
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect(page.getByText("вы сами потеряете доступ", { exact: false })).toBeVisible();
  await page.setExtraHTTPHeaders({});
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect.poll(() => from("192.168.1.5"), { timeout: 15_000 }).toBe(403);
  expect(await from("203.0.113.9")).toBe(200);

  await page.getByRole("radio", { name: "Открыт всем" }).check();
  await page.getByRole("button", { name: "Сохранить" }).click();
  await expect.poll(() => from("192.168.1.5"), { timeout: 15_000 }).toBe(200);
});

test("sign-in works by another local name, but not for a foreign site", async ({ page }) => {
  // Not APP_URL: the same computer under another name.
  await page.goto("http://localhost:3100/login");
  await page.getByLabel("Email").fill(ADMIN.email);
  await page.getByLabel("Пароль").fill(ADMIN.password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page).toHaveURL(/localhost:3100\/dashboard/);

  const foreign = await page.request.post("http://127.0.0.1:3100/api/auth/sign-in/email", {
    headers: { origin: "http://evil.example", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors" },
    data: { email: ADMIN.email, password: ADMIN.password },
  });
  expect(foreign.status()).toBe(403);
});

test("opened by an office address: redirects stay on it and sign-in is accepted", async () => {
  const host = "192.168.1.20:3100";
  const ctx = await playwrightRequest.newContext({ baseURL: "http://127.0.0.1:3100", extraHTTPHeaders: { host } });
  const redirect = await ctx.get("/clients", { maxRedirects: 0 });
  expect(redirect.status()).toBe(307);
  expect(redirect.headers()["location"]).toMatch(/^(\/login|http:\/\/192\.168\.1\.20:3100\/login)/);
  const signIn = await ctx.post("/api/auth/sign-in/email", { headers: { origin: `http://${host}` }, data: { email: ADMIN.email, password: ADMIN.password } });
  expect(signIn.status()).toBe(200);
  await ctx.dispose();
});
