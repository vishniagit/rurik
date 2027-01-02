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

    const employee = await worker.newPage();
    pages.push(employee);
    await employee.goto(crm + "/tasks?view=all");
    const bell = employee.getByRole("button", { name: /^Уведомления/ });
    const notice = employee.getByTestId("notification").filter({ hasText: /проверить смету/iu });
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
      if (op === "say") assert.equal(request.cmd.agent, "assistant");
      return { request, view: await response.json() };
    };
    const checkNotAssigned = async view => {
      assert.deepEqual(view.results, [], "No assignment or notification receipt before confirmation");
      assert.equal(view.items.length, 2);
      assert.deepEqual(view.items.find(i => i.id === old.id), old);
      assert.equal(view.tasks.some(t => /проверить смету/iu.test(t.title)), false);
      const list = await worker.request.get(crm + "/tasks?view=all", { maxRedirects: 0 });
      assert.equal(list.status(), 200);
      assert.doesNotMatch(await list.text(), /проверить смету/iu);
    };
    await page.goto(director + "/m?chat=" + chat.chatId);
    await page.locator("#director-input").waitFor();
    await page.locator('.dh-root[data-portable="true"]').waitFor();
    await expect(page.getByRole("button", { name: "Выбрать агента · Рюрик", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Начать разговор", exact: true }).click();
    const { view: draft } = await say("Нужно проверить смету");
    await checkNotAssigned(draft);
    const task = draft.items.find(i => i.id !== old.id);
    assert.equal(task.kind, "task");
    assert.match(task.title, /проверить смету/iu);
    assert.equal(task.assignee, null);
    assert.equal(task.date, "");
    assert.equal(task.time, "");
    assert.deepEqual(task.missing, ["Исполнитель", "Срок"]);
    assert.match(draft.turns.at(-1).spoken, /Кому поручить\?/iu);

    const { view: named } = await say("Ивану Петрову");
    await checkNotAssigned(named);
    const assigned = named.items.find(i => i.id === task.id);
    assert.equal(assigned.title, task.title);
    assert.equal(assigned.assignee, "staff");
    assert.equal(assigned.date, "");
    assert.equal(assigned.time, "");
    assert.deepEqual(assigned.missing, ["Срок"]);
    assert.match(named.turns.at(-1).spoken, /Когда нужен результат\?/iu);
    assert.doesNotMatch(named.turns.at(-1).answer, /Подготовил разбор|заказать папки|2 задачи/iu);

    const { view: ready } = await say("Завтра в пятнадцать");
    await checkNotAssigned(ready);
    const updated = ready.items.find(i => i.id === task.id);
    assert.equal(updated.title, task.title);
    assert.equal(updated.assignee, "staff");
    assert.deepEqual(updated.missing, []);
    const tomorrow = new Date(Date.parse(ready.turns.at(-1).createdAt) + 86400000);
    assert.equal(updated.date, new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(tomorrow));
    assert.equal(updated.time, "15:00");
    assert.match(ready.turns.at(-1).spoken, /подтвержд/iu);
    const card = page.locator(".dx-task-card").filter({ hasText: /проверить смету/iu });
    await expect(card).toContainText("Иван Петров");
    await expect(card).toContainText("15:00");
    await expect(page.getByRole("button", { name: "Подтвердить · 1", exact: true })).toBeVisible();
    // The bell fetches the employee's notification list on opening.
    await bell.click();
    await expect(employee.getByTestId("notification").or(employee.getByText(/^Пока тихо/)).first()).toBeVisible();
    await expect(notice).toHaveCount(0);
    await page.waitForFunction(() => typeof window.testSpeak === "function");
    if (process.env.RURIK_QA_SHOTS) {
      await page.screenshot({ path: ".preview/voice-assistant.png", animations: "disabled" });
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
    assert.equal(saved.reviewer, view.me);
    assert.equal(saved.title, updated.title);
    const replay = await post(request);
    for (const result of [view, replay]) {
      assert.deepEqual(result.items.map(i => i.id), [old.id]);
      assert.equal(result.tasks.some(t => t.title === old.title), false);
      assert.deepEqual(result.tasks.filter(t => t.title === saved.title).map(t => t.id), [saved.id]);
      assert.deepEqual(result.results.filter(r => r.taskId).map(r => r.taskId), [saved.id]);
      assert.equal(result.results.find(r => r.taskId === saved.id).notice, "sent");
    }
    await page.getByRole("button", { name: "Завершить разговор", exact: true }).click();
    await employee.goto(crm + "/tasks?view=all");
    const row = employee.getByTestId("task-" + saved.title);
    await expect(row).toHaveCount(1);
    await expect(row).toBeVisible();
    await employee.goto(crm + "/tasks?view=upcoming");
    await expect(row).toBeVisible();
    const assignmentPath = "/tasks?task=" + saved.id;
    await bell.click();
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText(saved.title);
    await notice.click();
    await expect(employee).toHaveURL(crm + assignmentPath);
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
    await expect(page.locator(".dc-live")).toContainText("Рюрик");
    await page.getByRole("button",{name:"Завершить разговор",exact:true}).click();
    await expect(page.locator(".dc-live")).toHaveCount(0);
    console.log("One tap to start and stop Rurik at 360px OK");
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
    const written = await post({requestId:randomUUID(), cmd:{op:"new",id:randomUUID(),projectId:null}});
    await page.goto(director+"/m?chat="+written.chatId);
    const type = async (text, op = "say") => {
      const input = page.locator("#director-input");
      await input.fill(text);
      const pending = page.waitForResponse(r => r.url() === api && r.request().method() === "POST" &&
        r.request().postDataJSON()?.cmd?.op === op);
      await page.getByRole("button", { name: "Отправить", exact: true }).click();
      const response = await pending;
      assert.equal(response.status(), 200);
      assert.ok(!response.request().postDataJSON().cmd.voice);
      await expect(input).toHaveValue("");
      return response.json();
    };
    const startText = await type("Нам нужно подготовить договор");
    assert.deepEqual(startText.items[0].missing, ["Исполнитель","Срок"]);
    const readyText = await type("Ивану Петрову, завтра к 15");
    assert.equal(readyText.items[0].id, startText.items[0].id);
    assert.equal(readyText.items[0].assignee, "staff");
    assert.deepEqual(readyText.results, []);
    await expect(page.locator(".dx-task-card")).toContainText("15:00");
    const resultText = await type("Подтверждаю", "confirm");
    assert.equal(resultText.items.length, 0);
    const typed = resultText.tasks.filter(i => i.title === "Подготовить договор" && i.assignee === "staff");
    assert.equal(typed.length, 1);
    assert.equal(resultText.results[0].taskId, typed[0].id);
    console.log("Typed conversation and explicit confirmation at 360px OK");
    assert.deepEqual(errors, []);
    console.log("Rurik voice conversation: recipient, deadline, confirmation, one CRM notification and assignment, older draft preserved OK");
  } finally {
    await Promise.all(pages.map(page => page.close()));
    await Promise.all(owned.map(context => context.close()));
  }
}
