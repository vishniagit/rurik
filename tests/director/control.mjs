import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url),
  fs = require("fs");
export async function control(page, pg) {
  const input = page.locator("#director-input");
  const send = async (q) => {
    await input.fill(q);
    await page.getByRole("button", { name: "Отправить", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("textarea").value === "");
  };
  await input.waitFor();
  await page.evaluate(() => document.fonts.ready);

  await page.waitForTimeout(350);
  await page.screenshot({path:"docs/reports/director-start.png"});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:"docs/reports/director-start-phone.png"});
  await page.setViewportSize({width:1440,height:950});
  await send(
    "По складу решили запускать сначала одну зону. Поставь мне на завтра к десяти сравнить сметы. По сайту пусть Иван Петров к пятнице пришлёт макет. И ещё мысль — может, сделать короткие планёрки по понедельникам. Пока просто запиши эту идею.",
  );
  await send("Ивану срок до понедельника. Остальное оставь.");
  await page.getByText("Подтвердить · 4").waitFor();
  const shot = async (n) => {
    await page.waitForTimeout(330);
    await page.screenshot({ path: "docs/reports/director-" + n + ".png" });
  };
  await shot("desktop");
  assert(await page.locator("#director-sidebar").evaluate(el=>el.scrollWidth<=el.clientWidth), "Sidebar content exceeds column width");
  const axe = fs.readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
  await page.addScriptTag({ content: axe });
  const checkAxe = async () =>
    assert.deepEqual(
      await page.evaluate(async () => {
        let a = await axe.run();
        return a.violations
          .filter((v) => ["serious", "critical"].includes(v.impact))
          .map((v) => [v.id, v.nodes.slice(0, 2).map((n) => n.target.join())]);
      }),
      [],
    );
  await checkAxe();
  for (const width of [1280, 1024, 960, 768, 412, 390, 360]) {
    await page.setViewportSize({ width, height: width > 600 ? 900 : 800 });
    await page.waitForTimeout(150);
    if (width === 390) {
      await page.locator(".dh-fold").click();
      await shot("mobile");
      assert.equal(await page.locator(".dh-item").count(),4);
      assert(await page.locator(".dh-review").evaluate(panel=>{
        const footer=panel.querySelector("footer").getBoundingClientRect();
        const top=panel.querySelector(".dh-list").getBoundingClientRect().top;
        return [...panel.querySelectorAll(".dh-item")].every(item=>{
          const box=item.getBoundingClientRect();
          return box.top>=top && box.bottom<=footer.top && box.right<=innerWidth;
        });
      }), "All four example cards must fit above Confirm at 390x800");
      assert.equal(await page.locator("#director-input").isVisible(),false);
      await page.getByRole("button",{name:"Снять выбор"}).click();
      assert.equal(await page.getByText("Подтвердить · 0").isDisabled(),true);
      await page.getByRole("button",{name:"Выбрать все"}).click();
      await checkAxe();
    }
    const info = await page.evaluate(() => ({
      w: document.body.scrollWidth,
      input: document.querySelector("textarea").getBoundingClientRect().bottom,
      nav: document.querySelector("nav").getBoundingClientRect().top,
    }));
    console.log(width, info);
    assert(info.w <= width);
    if (width < 960) assert(info.input < info.nav);
  }
  await page.getByText("Подтвердить · 4").click();
  await page.getByText("Уведомление добавлено в Рюрик").waitFor();
  await page.locator(".dh-review").waitFor({state:"hidden"});
  await page.locator(".dh-project").click();
  await page.getByRole("button", { name: "Новый склад", exact: true }).click();
  await page.getByRole("button", { name: "Материалы", exact: true }).click();
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByLabel("Источник").selectOption("note");
  await page.getByLabel("Название", { exact: true }).fill("Сметы");
  await page
    .getByLabel("Текст", { exact: true })
    .fill("Зона 1\nПозиция;Смета А;Смета Б\nПолы;125000;133000\nДвери;25000;28000");
  await page.locator("dialog").getByRole("button", { name: "Добавить", exact: true }).click();
  await page.getByText("Сметы", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Чат", exact: true }).click();
  await page.getByRole("button", { name: "Новый чат", exact: true }).click();
  await page.waitForTimeout(350);
  await send("С чего решили начать и какая смета выгоднее для первой зоны?");
  await page
    .getByText(/дешевле/)
    .first()
    .waitFor();
  await page.setViewportSize({ width: 1400, height: 900 });
  await shot("comparison");
  await send("Сохрани сравнение в материалы и прикрепи к моей задаче");
  await page.getByText("Подтвердить · 1").click();
  await page.waitForTimeout(400);
  assert.equal(
    (await pg.query("select count(*)::int as n from director_record where kind='work' and task_id is not null")).rows[0]
      .n,
    1,
  );
}
