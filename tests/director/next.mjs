import { control } from "./control.mjs";
// Exercise a local Next production build and Better Auth against a throwaway SQL fixture.
// One postgres-js connection, one PGlite session. No real credentials or external database.
import { createRequire } from "node:module";
import { boot } from "./fixture.mjs";
import { createServer } from "node:net";
import { createServer as http } from "node:http";
import { once } from "node:events";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");
const host = "127.0.0.1";
async function listen(server) {
  server.listen(0, host);
  await once(server, "listening");
  return server.address().port;
}
async function run() {
  const { pg, handle } = await boot();
  const pass = randomBytes(26).toString("hex");
  const { hashPassword } = await import("better-auth/crypto");
  const hash = await hashPassword(pass);
  await pg.query(
    "insert into account (id,account_id,provider_id,user_id,password,updated_at) values ('a','me','credential','me',$1,now()),('b','iv','credential','iv',$1,now())",
    [hash],
  );
  for (const name of ["Новый склад", "Сайт"])
    await handle(
      { id: "me", name: "Денис" },
      {
        requestId: crypto.randomUUID(),
        cmd: {
          op: "project",
          value: { name, goal: "", aliases: [], members: {}, clientId: null, dealId: null, archived: false },
        },
      },
    );
  const server = createServer((socket) => {
    server.close();
    let first = true,
      buffer = Buffer.alloc(0);
    let chain = Promise.resolve();
    socket.on("data", (b) => {
      buffer = Buffer.concat([buffer, b]);
      while (buffer.length >= 5) {
        const n = first ? buffer.readUInt32BE(0) : 1 + buffer.readUInt32BE(1);
        if (n < 4 || n > 16777216) {
          socket.destroy();
          return;
        }
        if (buffer.length < n) break;
        const frame = buffer.subarray(0, n);
        buffer = buffer.subarray(n);
        if (!first && frame[0] === 88) {
          socket.end();
          return;
        }
        first = false;
        chain = chain
          .then(async () => {
            const out = await pg.execProtocolRaw(frame);
            if (out.length) socket.write(Buffer.from(out));
          })
          .catch((e) => {
            console.error(e.message);
            socket.destroy();
          });
      }
    });
  });
  const dbPort = await listen(server);
  process.env.DATABASE_URL = "postgres://postgres@" + host + ":" + dbPort + "/postgres";
  global.pg = (await import("postgres")).default(process.env.DATABASE_URL, {
    max: 1,
    prepare: false,
    ssl: false,
    idle_timeout: 0,
    max_lifetime: 0,
  });
  assert.equal((await global.pg.unsafe("select count(*)::int as n from task"))[0].n, 1);
  console.log("DB connected");
  process.env.BETTER_AUTH_SECRET = randomBytes(40).toString("hex");
  process.env.NODE_ENV = "production";
  process.env.RURIK_DIRECTOR = "1";
  process.env.REDIS_URL = "redis://127.0.0.1:1";
  const web = http();
  const port = await listen(web);
  const url = (process.env.APP_URL = "http://" + host + ":" + port);
  const app = require("next")({ dev: false, hostname: host, port });
  await app.prepare();
  web.on("request", app.getRequestHandler());
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const account = async (email) => {
      const ctx = await browser.newContext({
        locale: "ru-RU",
        timezoneId: "Europe/Moscow",
        viewport: { width: 1440, height: 950 },
        serviceWorkers: "block",
      });
      const r = await ctx.request.post(url + "/api/auth/sign-in/email", {
        data: { email, password: pass },
        headers: { Origin: url },
      });
      assert.equal(r.status(), 200);
      return ctx;
    };
    assert.equal((await fetch(url + "/login")).status, 200);
    assert.equal((await fetch(url + "/m", { redirect: "manual" })).status, 307);
    console.log("Login available, anonymous redirected");
    const manager = await account("iv@test.invalid");
    const api = async (ctx, cmd) =>
      ctx.request.post(url + "/api/director", {
        headers: { Origin: url },
        data: { cmd, requestId: crypto.randomUUID() },
      });
    assert.equal((await api(manager, { op: "open" })).status(), 403);
    await manager.close();
    console.log("Manager denied");
    const admin = await account("director@test.invalid");
    assert.equal((await api(admin, { op: "open" })).status(), 200);
    const page = await admin.newPage();
    page.on("pageerror", (err) => console.log("UI error", err.message.slice(0, 180)));
    page.on("response", (r) => {
      if (r.status() >= 400) console.log("HTTP", r.status(), new URL(r.url()).pathname);
    });
    page.setDefaultTimeout(9000);
    await page.goto(url + "/m");
    console.log("Opened", new URL(page.url()).pathname);
    await control(page, { query: async (sql) => ({ rows: await global.pg.unsafe(sql) }) });
    console.log("Full Next conversation PASS");
    await page.goto(url + "/m");
    const input = page.locator("#director-input");
    await input.waitFor();
    await input.fill("Поставь мне проверить мобильную версию");
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    await page.getByText("Подтвердить · 1").waitFor();
    const second = await account("director@test.invalid");
    const mobile = await second.newPage();
    await mobile.setViewportSize({ width: 390, height: 800 });
    await mobile.goto(url + "/m");
    await mobile.locator(".dh-fold").click({ timeout: 8000 });
    await mobile.getByText("Подтвердить · 1").click();
    await mobile
      .getByText(/Задача создана/)
      .first()
      .waitFor({ timeout: 8000 });
    await second.close();
    const rejected = page.waitForResponse((r) => r.url() === url + "/api/director" && r.status() === 409);
    await page.getByText("Подтвердить · 1").click();
    await rejected;
    await page.getByText(/Показаны актуальные записи/).waitFor();
    await page.getByText("Подтвердить · 1").waitFor({ state: "hidden" });
    await page
      .getByText(/Задача создана/)
      .first()
      .waitFor();
    await page.goto(url + "/m/tasks");
    await page.getByText("Накидать мысли", { exact: true }).waitFor();
    assert.equal(
      (
        await global.pg.unsafe(
          "select count(*)::int as n from task where title='Проверить мобильную версию' and due_at is null",
        )
      )[0].n,
      1,
    );
    console.log("PASS Next, Better Auth, /m, /m/tasks and CRM write");
  } finally {
    await browser.close();
    web.close();
  }
}
setTimeout(() => {
  console.error("Next test timed out");
  process.exit(1);
}, 150000).unref();
run()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e.message, e.stack?.slice(-380));
    process.exit(1);
  });
