import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/** Run only with the temporary director session in the two-portal fixture. */
export async function verifyStudio(ctx, director) {
  const post = async cmd => {
    const res = await ctx.request.post(director + "/api/director", {
      headers: { Origin: director }, data: { requestId: randomUUID(), cmd },
    });
    assert.equal(res.status(), 200);
    return res.json();
  };
  const name = "Запуск офиса";
  const view = await post({ op: "project", value: { name, goal: "Подготовить помещение и согласовать бюджет до открытия.",
    aliases: [], members: {}, archived: false, clientId: null, dealId: null } });
  const page = await ctx.newPage();
  const errors = [], sent = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("request", r => {
    if (r.url() === director + "/api/director" && r.method() === "POST") {
      const cmd = r.postDataJSON()?.cmd;
      if (cmd?.op === "say") sent.push(cmd);
    }
  });
  page.setDefaultTimeout(7500);
  const button = (name, root = page) => root.getByRole("button", { name, exact: true });
  const tabs = page.locator(".dh-tabs");
  const input = page.locator("#director-input");
  const picture = async id => {
    // Let media queries and resize observers settle before taking measurements.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 1) console.log("Overflow elements", await page.evaluate(() =>
      [...document.querySelectorAll("body *")].filter(el=>el.getBoundingClientRect().right>innerWidth+1)
        .slice(0,12).map(el=>[el.tagName,el.getAttribute("class")?.slice(0,55),el.getBoundingClientRect().right])));
    assert.ok(overflow <= 1, id + " overflow " + overflow);
    if (process.env.RURIK_QA_SHOTS) {
      await page.screenshot({path:".preview/studio-" + id + ".png", animations:"disabled"});
    }
  };
  try {
    await page.addInitScript(() => {
      document.addEventListener("click", e => {
        const button = e.target.closest("button");
        if (button?.getAttribute("aria-label") === "Отправить") performance.mark("studio-submit");
        if (button?.closest(".dh-tabs") && button.textContent.trim() === "Задачи") performance.mark("studio-board");
      }, true);
      new MutationObserver(() => {
        for (const [mark, selector] of [["studio-submit",".dx-task-card"],["studio-board",".dt-board"]]) {
          if (!performance.getEntriesByName(mark, "mark").length || !document.querySelector(selector)) continue;
          performance.measure(mark + "-render",mark);
          performance.clearMarks(mark);
        }
      }).observe(document, { childList: true, subtree: true });
      class Recognizer {
        static async available() { return "available"; }
        get processLocally() { return this.local; }
        set processLocally(v) { this.local = v; }
        start() { if (!this.local || this.lang !== "ru-RU") throw Error("Unexpected speech engine"); }
        stop() {
          this.onresult({results:[[{transcript:"Проверить бюджет завтра в 10:00"}]]});
          this.onend();
        }
        abort() {}
      }
      Object.defineProperty(window, "SpeechRecognition", {value: Recognizer});
    });
    await page.setViewportSize({width:1440,height:940});
    await page.goto(director + "/m?chat=" + view.chatId);
    await page.locator(".dh-intro").waitFor();
    await page.locator(".dx-summary").waitFor();
    await button("Задача голосом").waitFor();
    await picture("desktop");
    await page.locator(".dh-project").click();
    await page.getByLabel("Поиск проектов").fill("запуск");
    await button(name, page.getByRole("dialog")).waitFor();
    await button("Закрыть").click();
    await button("Выбрать агента · Рюрик").click();
    await picture("agents");
    await button("Планировщик", page.getByRole("dialog")).click();
    await page.locator(".dx-suggestion").click();
    assert.match(await input.inputValue(), /Составь план/);
    assert.equal(sent.length, 0);
    await button("Задачи", tabs).click();
    await button("Открыть черновик").click();
    assert.match(await input.inputValue(), /Составь план/);
    await input.fill("");
    await page.setViewportSize({width:360,height:800});
    await picture("mobile");
    await button("Задачи", tabs).click();
    await button("Задача голосом").click();
    await button("Завершить диктовку").click();
    await page.waitForFunction(() => document.querySelector("#director-input")?.value.includes("бюджет"));
    assert.match(await input.inputValue(), /^Поставь мне задачу Проверить бюджет завтра в 10:00/);
    assert.equal(sent.length, 0);
    await button("Отправить").click();
    const card = page.locator(".dx-task-card");
    await card.waitFor();
    assert.match(await card.innerText(), /Запуск офиса/);
    assert.match(await card.innerText(), /10:00/);
    assert.equal((await post({op:"open",chatId:view.chatId})).tasks.filter(t=>t.projectId===view.projectId).length,0);
    await picture("confirm");
    await button("Создать задачу",card).click();
    await page.locator(".dh-result").waitFor();
    await button("Задачи",tabs).click();
    const search = page.getByLabel("Поиск по задачам");
    await search.fill("бюджет");
    assert.equal(await page.locator(".dt-open").count(), 1);
    await search.fill("несуществующая");
    assert.equal(await page.locator(".dt-open").count(), 0);
    await search.fill("");
    await button("Добавить задачу").click();
    assert.equal(await input.inputValue(), "Поставь мне задачу ");
    await input.fill("Поставь мне задачу заказать мебель сегодня");
    await button("Отправить").click();
    await button("Создать задачу",card).click();
    await page.locator(".dh-result").last().getByText(/мебель/i).waitFor();
    await button("Задачи",tabs).click();
    assert.equal(await page.locator(".dt-open").count(), 2);
    await picture("tasks");
    await button("Чат",tabs).click();
    await button("История и настройки").click();
    await page.getByLabel("Найти беседу").fill(name);
    await page.locator(".dx-chats button").getByText(name,{exact:true}).first().waitFor();
    await button("Закрыть").click();
    await page.setViewportSize({width:1440,height:940});
    await page.locator(".dx-summary").waitFor();
    assert.equal(await page.getByText("Подтверждаю выбранные пункты", {exact:true}).count(), 0);
    await picture("chat");
    const metrics = await page.evaluate(() => ["studio-submit-render","studio-board-render"].map(
      name => performance.getEntriesByName(name,"measure").map(entry => Math.round(entry.duration))));
    assert.equal(metrics[0].length,2);
    console.log("Local click to confirmation card / task panel in DOM (ms)",...metrics);
    await page.reload();
    await input.waitFor();
    assert.equal(await input.inputValue(), "");
    const saved = await post({ op:"open",chatId:view.chatId });
    assert.equal(saved.tasks.filter(t => t.projectId===view.projectId).length, 2);
    assert.equal(sent.length,2);
    // Both loopback portals run without an AI provider. The chosen agent
    // must reach the server, label the fallback and preserve real task links.
    await button("Выбрать агента · Рюрик").click();
    await button("Планировщик", page.getByRole("dialog")).click();
    await page.locator(".dx-suggestion").click();
    await button("Отправить").click();
    await page.getByText(/Планировщик не подготовил ответ/).first().waitFor();
    assert.equal(sent.at(-1).agent,"planner");
    const brief = await post({ op:"open",chatId:view.chatId });
    assert.equal(brief.turns.at(-1).sources.filter(s=>s.task).length,2);
    await button("Выбрать агента · Планировщик").click();
    await button("Редактор", page.getByRole("dialog")).click();
    await input.fill("Текст для правки.\nПоставь мне задачу согласовать отчёт завтра");
    await button("Отправить").click();
    await page.getByText(/Редактор не подготовил ответ/).first().waitFor();
    assert.equal(sent.at(-1).agent,"editor");
    const edited = await post({ op:"open",chatId:view.chatId });
    assert.equal(edited.items.length,0);
    assert.equal(edited.tasks.filter(t=>t.projectId===view.projectId).length,2);
    await button("Новый чат", page.locator(".dh-rail")).click();
    await button("Выбрать агента · Рюрик").waitFor();
    await page.locator(".dh-intro").waitFor();
    await page.emulateMedia({reducedMotion:"reduce", colorScheme:"dark"});
    await page.setViewportSize({width:1150,height:768});
    await picture("laptop");
    await page.setViewportSize({width:360,height:720});
    await picture("small");
    assert.deepEqual(errors,[]);
    console.log("Director desktop, agent suggestions, mobile voice and text task confirmations, search and reload OK");
  } catch (error) {
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/studio-error.png"});
    throw error;
  } finally { await page.close(); }
}
