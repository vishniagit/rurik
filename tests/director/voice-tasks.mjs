import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect } from "@playwright/test";

// Only the in-memory two-portal fixture. Reuse its signed-in contexts so this
// scenario does not consume any more attempts from the real login limiter.
export async function verifyVoiceTasks(browser, crm, director, email, password, ctx, staff) {
  for (const origin of [crm, director]) assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const owned = [];
  const pages = [];
  const signIn = async (origin, user) => {
    const context = await browser.newContext({ locale: "ru-RU", timezoneId: "Europe/Moscow", serviceWorkers: "block" });
    owned.push(context);
    const login = await context.request.post(origin + "/api/auth/sign-in/email", {
      headers: { Origin: origin }, data: { email: user, password }, maxRedirects: 0,
    });
    assert.equal(login.status(), 200);
    return context;
  };
  try {
    const leader = ctx ?? await signIn(director, email);
    const worker = staff ?? await signIn(crm, "staff@rurik.test");
    const api = director + "/api/director";
    const post = async data => {
      const response = await leader.request.post(api, { headers: { Origin: director }, data });
      assert.equal(response.status(), 200, data.cmd.op);
      return response.json();
    };
    const chat = await post({ requestId: randomUUID(), cmd: { op: "new", id: randomUUID(), projectId: null } });
    const before = await post({
      chatId: chat.chatId, revision: chat.revision, requestId: randomUUID(),
      cmd: { op: "say", text: "Поставь мне задачу заказать папки завтра в 10" },
    });
    assert.equal(before.items.length, 1);
    const old = before.items[0];
    assert.deepEqual(old.missing, []);

    const page = await leader.newPage();
    pages.push(page);
    page.setDefaultTimeout(20000);
    await page.setViewportSize({ width: 1440, height: 940 });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message.slice(0, 120)));
    // Exercise the real conversation, voice-session and confirmation routes.
    // Only the device capabilities and microphone input are simulated.
    await page.route(api + "?status=1", async route => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), speech: false, tts: false } });
    });
    await page.addInitScript(() => {
      class Recognizer {
        static async available() { return "available"; }
        get processLocally() { return this.local; }
        set processLocally(value) { this.local = value; }
        start() {
          if (!this.local || this.lang !== "ru-RU") throw Error("Unexpected speech engine");
          window.testSpeak = transcript => {
            delete window.testSpeak;
            this.onresult({ results: [[{ transcript }]] });
            this.onend();
          };
        }
        abort() { delete window.testSpeak; }
        stop() { this.abort(); this.onend(); }
      }
      Object.defineProperty(window, "SpeechRecognition", { value: Recognizer });
      Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], cancel() {} } });
      Object.defineProperty(navigator, "mediaDevices", { value: {
        getUserMedia: async () => { throw Error("Real microphone access is forbidden in this test"); },
      } });
    });
    const say = async (text, op = "say") => {
      await page.waitForFunction(() => typeof window.testSpeak === "function");
      const pending = page.waitForResponse(r => r.url() === api && r.request().method() === "POST" &&
        r.request().postDataJSON()?.cmd?.op === op);
      await page.evaluate(line => window.testSpeak(line), text);
      const response = await pending;
      assert.equal(response.status(), 200, op);
      const request = response.request().postDataJSON();
      assert.equal(request.cmd.voice, true);
      assert.equal(request.chatId, chat.chatId);
      if (op === "say") assert.equal(request.cmd.agent, "coordinator");
      return { request, view: await response.json() };
    };
    const checkNotAssigned = async view => {
      assert.equal(view.tasks.some(t => /проверить смету/iu.test(t.title)), false);
      const list = await worker.request.get(crm + "/tasks?view=all", { maxRedirects: 0 });
      assert.equal(list.status(), 200);
      assert.doesNotMatch(await list.text(), /проверить смету/iu);
    };
    await page.goto(director + "/m?chat=" + chat.chatId);
    await page.locator("#director-input").waitFor();
    await page.getByRole("button", { name: "Выбрать агента · Рюрик", exact: true }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Координатор", exact: true }).click();
    await page.locator('.dh-root[data-portable="true"]').waitFor();
    await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
    const { view: draft } = await say("Рюрик, поставь задачу Ивану Петрову проверить смету");
    assert.equal(draft.items.length, 2);
    const task = draft.items.find(i => i.id !== old.id);
    assert.equal(task.kind, "task");
    assert.match(task.title, /проверить смету/iu);
    assert.equal(task.assignee, "staff");
    assert.deepEqual(task.missing, ["Срок"]);
    await checkNotAssigned(draft);

    const { view: ready } = await say("Срок завтра в 15");
    const updated = ready.items.find(i => i.id === task.id);
    assert.equal(ready.items.length, 2);
    assert.equal(updated.assignee, "staff");
    assert.deepEqual(updated.missing, []);
    const tomorrow = new Date(Date.parse(ready.turns.at(-1).createdAt) + 86400000);
    assert.equal(updated.date, new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(tomorrow));
    assert.equal(updated.time, "15:00");
    assert.equal(ready.items.find(i => i.id === old.id).time, old.time);
    await checkNotAssigned(ready);
    const card = page.locator(".dx-task-card").filter({ hasText: /проверить смету/iu });
    await expect(card).toContainText("Иван Петров");
    await expect(card).toContainText("15:00");
    await expect(page.getByRole("button", { name: "Подтвердить · 1", exact: true })).toBeVisible();
    await page.waitForFunction(() => typeof window.testSpeak === "function");
    if (process.env.RURIK_QA_SHOTS) {
      await page.screenshot({ path: ".preview/voice-coordinator.png", animations: "disabled" });
    }

    const { request, view } = await say("Рюрик, подтверждаю", "confirm");
    assert.deepEqual(request.cmd.ids, [task.id]);
    const delegated = view.tasks.filter(t => /проверить смету/iu.test(t.title));
    assert.equal(delegated.length, 1);
    const saved = delegated[0];
    assert.equal(saved.assignee, "staff");
    assert.equal(saved.date, updated.date);
    assert.equal(saved.time, updated.time);
    // A lost response must not duplicate the task or consume an older draft.
    assert.equal(view.results.find(r=>r.taskId===saved.id).notice,"sent");
    assert.equal(saved.reviewer, view.me);
    const replay = await post(request);
    for (const result of [view, replay]) {
      assert.deepEqual(result.items.map(i => i.id), [old.id]);
      assert.equal(result.tasks.some(t => t.title === old.title), false);
      assert.deepEqual(result.tasks.filter(t => t.title === saved.title).map(t => t.id), [saved.id]);
      assert.deepEqual(result.results.filter(r => r.taskId).map(r => r.taskId), [saved.id]);
    }
    await page.getByRole("button", { name: "Завершить разговор", exact: true }).click();
    const employee = await worker.newPage();
    pages.push(employee);
    await employee.goto(crm + "/tasks?view=all");
    const row = employee.getByTestId("task-" + saved.title);
    await expect(row).toHaveCount(1);
    await expect(row).toBeVisible();
    await employee.goto(crm + "/tasks?view=upcoming");
    await expect(row).toBeVisible();
    const assignmentPath = "/tasks?task=" + saved.id;
    await employee.goto(crm + assignmentPath);
    await expect(employee.getByText("Поручение из уведомления", {exact:true})).toBeVisible();
    await expect(row).toHaveCount(1);
    await expect(row).toBeVisible();
    const anon = await browser.newContext({serviceWorkers:"block"});
    owned.push(anon);
    const redirect = await anon.request.get(crm + assignmentPath, {maxRedirects:0});
    assert.equal(redirect.status(),307);
    assert.equal(new URL(redirect.headers().location,crm).searchParams.get("next"),assignmentPath);
    if(process.env.RURIK_QA_SHOTS)
      await employee.screenshot({path:".preview/voice-crm.png",animations:"disabled"});
    await page.goto(director + "/m/tasks?seg=delegated");
    const control = page.getByTestId("m-task-" + saved.title);
    await expect(control).toHaveCount(1);
    await expect(control).toBeVisible();
    await expect(control).toHaveAttribute("id", "task-" + saved.id);
    if(process.env.RURIK_QA_SHOTS)
      await page.screenshot({path:".preview/voice-delegated.png",animations:"disabled"});
    const clean = await post({requestId:randomUUID(), cmd:{op:"new",id:randomUUID(),projectId:null}});
    await page.setViewportSize({width:360,height:800});
    await page.goto(director+"/m?chat="+clean.chatId);
    const start = page.getByRole("button",{name:/Обсудить поручение/});
    await expect(start).toBeVisible();
    if (process.env.RURIK_QA_SHOTS)
      await page.screenshot({path:".preview/voice-home-360.png",animations:"disabled"});
    await start.click();
    await page.waitForFunction(() => typeof window.testSpeak === "function");
    await expect(page.locator(".dc-live")).toContainText("Координатор");
    await page.getByRole("button",{name:"Завершить разговор",exact:true}).click();
    await expect(page.locator(".dc-live")).toHaveCount(0);
    console.log("One tap to start and stop Coordinator at 360px OK");
    const question = await post({chatId:clean.chatId,revision:clean.revision,requestId:randomUUID(),
      cmd:{op:"say",agent:"planner",text:"Что ты умеешь?"}});
    await page.goto(director+"/m?chat="+question.chatId);
    await page.getByRole("button",{name:"В задачу",exact:true}).click();
    const dialog = page.getByRole("dialog",{name:"Задача из ответа"});
    await dialog.getByLabel("Что сделать").fill("Согласовать план поставки");
    await dialog.getByRole("button",{name:"Завтра",exact:true}).click();
    await dialog.getByLabel("Время, МСК").fill("11:30");
    if (process.env.RURIK_QA_SHOTS)
      await page.screenshot({path:".preview/voice-from-answer-360.png",animations:"disabled"});
    const draftResponse = page.waitForResponse(r=>r.url()===api && r.request().method()==="POST" &&
      r.request().postDataJSON()?.cmd?.op==="taskDraft");
    await dialog.getByRole("button",{name:"Подготовить черновик"}).click();
    const reply = await draftResponse;
    assert.equal(reply.status(),200);
    const draftView = await reply.json();
    assert.equal(draftView.items.length,1);
    assert.equal(draftView.items[0].title,"Согласовать план поставки");
    assert.equal(draftView.items[0].time,"11:30");
    assert.equal(draftView.tasks.some(t=>t.title==="Согласовать план поставки"),false);
    await expect(dialog).toHaveCount(0);
    const received = page.locator(".dx-task-card").filter({hasText:"Согласовать план поставки"});
    await received.getByRole("button",{name:"Создать задачу",exact:true}).click();
    await expect(page.locator(".dh-result").filter({hasText:"Согласовать план поставки"})).toHaveCount(1);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth+1));
    console.log("Agent reply to editable draft and personal task at 360px OK");
    assert.deepEqual(errors, []);
    console.log("Voice conversation: one CRM assignment after deadline and confirmation, older draft preserved OK");
  } finally {
    await Promise.all(pages.map(page => page.close()));
    await Promise.all(owned.map(context => context.close()));
  }
}
