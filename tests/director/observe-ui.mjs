import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/** The observer opens another cabinet in a real build. `ctx` is signed in as the observer; `db` is the in-memory test database. */
export async function verifyObserver(browser, ctx, director, db, password) {
  const shot = (page, name) => process.env.RURIK_QA_SHOTS && page.screenshot({ path: ".preview/observe-" + name + ".png" });
  const viewer = (await db.query('select id from "user" where email=$1', ["director@rurik.test"])).rows[0].id;
  await db.query(`insert into "user"(id,name,email,role) values('chief','Анна','chief@rurik.test','admin')`);
  await db.query(`insert into account(id,account_id,provider_id,user_id,password,updated_at)
    select 'chief-login','chief','credential','chief',password,now() from account where user_id=$1`, [viewer]);
  const path = director + "/api/director/observe?owner=chief";
  const get = (url) => ctx.request.get(url, { maxRedirects: 0 });
  assert.equal((await get(path)).status(), 403, "the administrator role alone gives nothing");
  assert.equal((await get(director + "/m/observe")).status(), 307);

  const chief = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", serviceWorkers: "block" });
  try {
    const login = await chief.request.post(director + "/api/auth/sign-in/email", {
      headers: { Origin: director }, data: { email: "chief@rurik.test", password },
    });
    assert.equal(login.status(), 200);
    const run = async (cmd, v) => {
      const r = await chief.request.post(director + "/api/director", {
        headers: { Origin: director }, data: { cmd, requestId: randomUUID(), chatId: v?.chatId, revision: v?.revision },
      });
      assert.equal(r.status(), 200, cmd.op);
      return r.json();
    };
    let v = await run({ op: "open" });
    v = await run({ op: "say", text: "Поставь мне проверить поставку сегодня" }, v);
    v = await run({ op: "confirm", ids: v.items.map((i) => i.id) }, v);
    await run({ op: "material", title: "Условия поставки", folder: "Договоры", body: "Срок поставки — десять дней" }, v);

    await db.query("insert into app_setting(key,value) values('directorObservers',$1)", [{ viewers: { [viewer]: ["chief"] } }]);
    const before = (await db.query("select count(*) n, max(updated_at) u from director_chat")).rows[0];
    for (const method of ["post", "put", "patch", "delete"])
      assert.ok((await ctx.request[method](path, { headers: { Origin: director }, data: {} })).status() >= 400, method);
    assert.equal((await chief.request.get(director + "/api/director/observe?owner=" + viewer)).status(), 403);

    const page = await ctx.newPage();
    const writes = [];
    page.on("request", (r) => { if (r.method() !== "GET") writes.push(new URL(r.url()).pathname); });
    await page.setViewportSize({ width: 1440, height: 950 });
    await page.goto(director + "/m");
    await page.locator("#director-input").waitFor();
    await page.getByRole("link", { name: "Кабинет: Анна" }).click();
    await page.getByText("Только просмотр", { exact: true }).waitFor();
    writes.length = 0;
    await page.getByText("Поставь мне проверить поставку сегодня", { exact: true }).waitFor();
    assert.equal(await page.locator("#director-input, textarea").count(), 0);
    await shot(page, "desktop");
    await page.getByRole("button", { name: "План", exact: true }).click();
    await page.getByRole("heading", { name: /Сегодня · 1/ }).waitFor();
    await page.getByRole("button", { name: "Материалы", exact: true }).click();
    await page.getByRole("button", { name: "Открыть текст" }).click();
    await page.locator("dialog").getByText("Срок поставки — десять дней").waitFor();
    await page.getByRole("button", { name: "Закрыть", exact: true }).click();
    for (const width of [390, 360]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth), "page is wider than the phone");
    }
    await page.getByRole("button", { name: "Чат", exact: true }).click();
    await page.waitForTimeout(300);
    await shot(page, "phone");
    assert.deepEqual(writes, [], "the view sent something other than GET");
    await page.getByRole("link", { name: "В свой кабинет" }).click();
    await page.locator("#director-input").waitFor();
    await page.getByRole("button", { name: "История и настройки", exact: true }).click();
    await page.getByRole("link", { name: "Посмотреть кабинет: Анна" }).waitFor();
    await shot(page, "entry-phone");
    await page.close();
    assert.deepEqual((await db.query("select count(*) n, max(updated_at) u from director_chat")).rows[0], before);
    await db.query("delete from app_setting where key='directorObservers'");
    assert.equal((await get(path)).status(), 403);
  } finally {
    await chief.close();
  }
  console.log("Observer: named viewer, read-only page, phone layout and revocation OK");
}
