import assert from "node:assert/strict";

// Only run inside portable-portals --verify with the disposable director session.
export async function verifyResponsiveness(ctx, director) {
  assert.match(director, /^http:\/\/127\.0\.0\.1:\d+$/);
  const api = director + "/api/director";
  const page = await ctx.newPage();
  const errors = [], sent = [], held = new Map();
  const timeout = 10000;
  page.setDefaultTimeout(timeout);
  page.on("pageerror", e => errors.push(e.message.slice(0, 120)));

  // Hold just the next matching request. Nothing depends on sleeps or the speed
  // of the test machine. Each wait has a deadline, including missing requests.
  async function intercept(op, trigger, limit = timeout) {
    const { promise, resolve, reject } = Promise.withResolvers();
    held.set(op, resolve);
    const timer = setTimeout(() => reject(Error("Timed out waiting for " + op)), limit);
    try {
      const [route] = await Promise.all([promise, trigger()]);
      return route;
    } finally {
      clearTimeout(timer);
      held.delete(op);
    }
  }
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.bringToFront();
    await page.route(api, route => {
      const req = route.request();
      const body = req.method() === "POST" && req.postDataJSON();
      const op = body?.cmd?.op ?? body?.op;
      if (op === "say") sent.push(body);
      const capture = held.get(op);
      if (!capture) return route.continue();
      held.delete(op);
      capture(route);
    });
    await page.goto(director + "/m", { waitUntil: "domcontentloaded" });
    const input = page.locator("#director-input");
    const send = page.getByRole("button", { name: "Отправить", exact: true });
    const stop = page.getByRole("button", { name: "Остановить запрос", exact: true });
    const progress = page.getByTestId("chat-progress");
    const stopped = page.locator(".dh-activity[data-state='stopped']");
    const pending = page.locator(".dh-activity[data-state='pending']");
    const retry = page.getByRole("button", { name: "Повторить", exact: true });
    const received = async text => {
      const message = page.locator(".dh-turn .dh-you").getByText(text, { exact: true });
      await message.first().waitFor();
      await pending.waitFor({ state: "hidden" });
      assert.equal(await message.count(), 1);
      assert.equal(await input.inputValue(), "");
    };
    await input.waitFor();
    const text = "Поставь мне проверить договор перед встречей";
    const draft = await intercept("draft", () => input.fill(text));
    const req = draft.request(), data = req.postDataJSON();
    assert.equal(req.headers()["x-rurik-draft"], "compact");
    assert.equal(data.cmd.text, text);
    const compact = await draft.fetch({ timeout });
    assert.equal(compact.status(), 200);
    const ack = await compact.json();
    assert.deepEqual(ack, { draft: true, chatId: data.chatId, revision: data.revision + 1, input: text });
    // Replay the very same operation without the opt-in header. This compares
    // identical revisions and also proves that the retry did not save twice.
    const standard = await ctx.request.post(api, { headers: { Origin: director }, data, timeout });
    assert.equal(standard.status(), 200);
    const full = await standard.json();
    assert.ok(Array.isArray(full.turns));
    assert.equal(full.chatId, ack.chatId);
    assert.equal(full.input, text);
    assert.equal(full.revision, ack.revision);
    const small = (await compact.body()).length, large = (await standard.body()).length;
    assert.ok(small < large);
    console.log("Draft JSON bytes, standard / compact:", large, "/", small);

    // No acknowledgement reaches the browser until feedback is visible.
    await send.evaluate(button => button.addEventListener("click", () => performance.mark("send-click"), { once: true }));
    const first = await intercept("say", async () => {
      await send.dblclick();
      await pending.waitFor();
      assert.ok(await stop.isEnabled());
      const ms = await pending.evaluate(el => {
        const box = el.getBoundingClientRect();
        if (box.top < 0 || box.bottom > innerHeight || box.left < 0 || box.right > innerWidth) return -1;
        return Math.round(performance.measure("pending-visible", "send-click").duration);
      });
      assert.ok(ms >= 0, "Pending status must fit in the mobile viewport");
      console.log("Double click, feedback observed before draft acknowledgement (ms):", ms);
      await draft.fulfill({ response: compact });
    });
    assert.equal(sent.length, 1);
    assert.equal(sent[0].cmd.text, text);
    assert.equal(sent[0].revision, ack.revision);
    // Lose the response *after* the actual server committed. A fresh request ID
    // on retry would create a second turn or cause a revision conflict here.
    const committed = await first.fetch({ timeout });
    assert.equal(committed.status(), 200);
    assert.ok(await pending.isVisible());
    assert.ok(await stop.isEnabled());
    await first.abort("connectionreset");
    await retry.waitFor();
    assert.equal(await input.inputValue(), text);
    const repeat = await intercept("say", () => retry.click());
    assert.equal(sent.length, 2);
    assert.equal(sent[1].requestId, sent[0].requestId);
    assert.equal(sent[1].cmd.text, text);
    await repeat.continue();
    await received(text);
    await retry.waitFor({ state: "hidden" });
    console.log("Lost response, retained input and idempotent retry OK");

    // Leave the focus refresh unanswered while the next message goes through.
    const refresh = await intercept("open", () => page.evaluate(() => window.dispatchEvent(new Event("focus"))));
    const next = "Поставь мне сверить сроки поставки";
    await input.fill(next);
    const start = performance.now();
    const second = await intercept("say", () => send.click(), 5000);
    const elapsed = Math.round(performance.now() - start);
    assert.equal(sent[2].cmd.text, next);
    await second.continue();
    await received(next);
    assert.equal(sent.length, 3);
    await refresh.abort();
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log("Focus refresh held, send reached network (ms):", elapsed);

    // The reported utterance used to add a decision to an unrelated project.
    // Exercise it from another project, including a lost acknowledgement.
    const post = async data => {
      const response = await ctx.request.post(api, { headers: { Origin: director }, data, timeout });
      assert.equal(response.status(), 200);
      return response.json();
    };
    const requestId = () => crypto.randomUUID();
    const original = await post({ requestId: requestId(), cmd: { op: "project", value: {
      name: "Проект 1", goal: "", aliases: [], members: {}, archived: false, clientId: null, dealId: null,
    } } });
    const say = (view, text, voice = false) => post({
      chatId: view.chatId, revision: view.revision, requestId: requestId(), cmd: { op: "say", text, voice },
    });
    const seed = await say(original, "Поставь мне перепроверить сумму завтра");
    assert.ok(seed.items.length);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.goto(director + "/m?chat=" + original.chatId);
    await input.waitFor();
    const phrase = "новый проект пока назовем его тестовый ";
    await input.fill(phrase);
    const heldProject = await intercept("say", () => send.click());
    const bubble = page.locator('.dh-turn[data-pending="true"] .dh-you');
    await bubble.waitFor();
    assert.equal((await bubble.innerText()).trim(), phrase.trim());
    assert.match(await pending.innerText(), /Проверяю проект/);
    assert.equal(await input.inputValue(), "");
    const motion = loc => loc.evaluate(el => getComputedStyle(el).animationName);
    assert.equal(await motion(bubble), "dh-send");
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await motion(bubble), "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/project-wait.png"});
    const savedProject = await heldProject.fetch({ timeout });
    assert.equal(savedProject.status(), 200);
    const result = await savedProject.json();
    const created = result.projects.filter(p => p.name === "Тестовый");
    assert.equal(created.length, 1);
    assert.deepEqual(created[0].members, {});
    assert.equal(result.projectId, original.projectId);
    assert.deepEqual(result.items, seed.items);
    assert.deepEqual(result.records, seed.records);
    assert.deepEqual(result.tasks, seed.tasks);
    assert.equal(result.results.at(-1).projectId, created[0].id);
    await heldProject.abort("connectionreset");
    await retry.waitFor();
    assert.equal(await input.inputValue(), phrase);
    await retry.click();
    const link = page.getByRole("button", { name: "Открыть проект «Тестовый»", exact: true });
    await link.waitFor();
    assert.equal(await link.count(), 1);
    assert.equal(await motion(page.locator('.dh-turn[data-fresh="true"] .dh-reply')), "dh-appear");
    await page.getByText("Проект «Тестовый» создан.", { exact: false }).waitFor();
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/project-result.png"});
    await page.reload();
    await link.waitFor();
    assert.equal(await page.locator('[data-fresh="true"]').count(), 0);
    assert.equal(await page.locator(".dh-turn").count(), seed.turns.length + 1);
    await link.click();
    await page.locator(".dh-project").filter({hasText:"Тестовый"}).waitFor();
    assert.equal(await page.locator(".dh-turn").count(), 0);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    const again = await say(result, "Создай проект ТЕСТОВЫЙ");
    assert.equal(again.projects.length, result.projects.length);
    assert.match(again.turns.at(-1).answer, /уже существует/);
    const voice = await say(again, "Создай проект Проверка голоса", true);
    assert.equal(voice.projects.length, result.projects.length);
    assert.match(voice.turns.at(-1).answer, /подтвердите/);
    const unnamed = await say(voice, "Создай новый проект");
    assert.equal(unnamed.projects.length, result.projects.length);
    await page.goto(director + "/m?chat=" + original.chatId);
    await page.getByRole("button", {name:"Создать проект «Проверка голоса»", exact:true}).click();
    assert.equal(await page.locator('dialog input[name="name"]').inputValue(), "Проверка голоса");
    await page.getByRole("button",{name:"Закрыть",exact:true}).click();
    await page.getByRole("button",{name:"Указать название проекта",exact:true}).click();
    assert.equal(await page.locator('dialog input[name="name"]').inputValue(), "");
    await page.getByRole("button",{name:"Закрыть",exact:true}).click();
    assert.deepEqual(errors, []);
    console.log("Project creation, existing items, lost reply, duplicate, project navigation, voice and motion OK");

    // The local fixture has no model. Short conversational questions still
    // receive a real answer and leave the outstanding review unchanged.
    const simple = "Ты на связи?";
    await input.fill(simple);
    const quickRequest = await intercept("say", () => send.click());
    const quickResponse = await quickRequest.fetch({ timeout });
    const quick = await quickResponse.json();
    assert.equal(quick.turns.at(-1).answer, "Я на связи. Сообщение получил.");
    assert.deepEqual(quick.items, unnamed.items);
    assert.equal(quick.counter, unnamed.counter);
    assert.equal(quick.projectId, unnamed.projectId);
    assert.deepEqual(quick.results, unnamed.results);
    await quickRequest.fulfill({ response: quickResponse });
    await received(simple);
    const repeatFast = await post(quickRequest.request().postDataJSON());
    assert.equal(repeatFast.turns.length, quick.turns.length);
    assert.equal(repeatFast.revision, quick.revision);
    const draftFast = await post({requestId:requestId(),chatId:quick.chatId,revision:quick.revision,
      cmd:{op:"draft",text:"Черновик, который не надо заменять"}});
    const restore = await say(draftFast, "Какой проект открыт?", true);
    assert.equal(restore.input, draftFast.input);
    assert.match(restore.turns.at(-1).answer, /Открыт проект «Проект 1»/);
    assert.deepEqual(restore.items, quick.items);
    console.log("Fast answers, idempotent retry, voice draft, retained project and open items OK");
    const general = await post({requestId:requestId(),cmd:{op:"open", projectId:null}});
    const listed = await say(general, "Какие у меня проекты?");
    const listing = listed.turns.at(-1);
    assert.ok(listing.sources.some(s=>s.projectName && s.id === created[0].id));
    assert.ok(listing.answer.includes("Тестовый"));
    await post({requestId:requestId(),cmd:{op:"project",value:{...created[0],archived:true}}});
    const archived = await post({requestId:requestId(),cmd:{op:"open", chatId:general.chatId}});
    const invalidated = archived.turns.find(t=>t.id===listing.id);
    assert.ok(!invalidated.answer.includes("Тестовый"));
    assert.deepEqual(invalidated.sources, []);
    console.log("Archived project names removed from historical fast replies OK");

    // Keep these transactions separate from the history and review fixtures.
    const room = await post({requestId:requestId(), cmd:{op:"new", id:requestId(), projectId:null}});
    await page.goto(director + "/m?chat=" + room.chatId);
    await input.waitFor();
    const before = sent.length;
    const originalText = "Создай проект Проверка остановки";
    const heldDraft = await intercept("draft", () => input.fill(originalText));
    const savedDraft = await heldDraft.fetch({timeout});
    assert.equal(savedDraft.status(), 200);
    await send.click();
    await stop.press("Enter");
    await heldDraft.fulfill({response:savedDraft});
    await stopped.waitFor();
    await send.waitFor();
    assert.equal(await input.inputValue(), originalText);
    assert.equal(sent.length, before, "A stopped request must not run when draft saving completes");

    // Deliver cancel before the original say. A delayed or retried say must
    // not execute even when handled by another worker without a live signal.
    const delayed = await intercept("say", () => send.click());
    const blocked = delayed.request().postDataJSON();
    await progress.waitFor();
    const moving = () => progress.evaluate(el => el.getAnimations({subtree:true})
      .some(animation => animation.effect?.getTiming().iterations === Infinity));
    assert.ok(await moving());
    assert.ok(await progress.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.top >= 0 && box.bottom <= innerHeight && box.left >= 0 && box.right <= innerWidth;
    }));
    await page.emulateMedia({reducedMotion:"reduce"});
    assert.equal(await moving(), false);
    assert.ok(await progress.isVisible());
    await page.emulateMedia({reducedMotion:"no-preference"});
    const cancel = await intercept("cancel", () => stop.click());
    const cancellation = cancel.request().postDataJSON();
    assert.equal(cancellation.chatId, room.chatId);
    assert.equal(cancellation.requestId, blocked.requestId);
    assert.equal(cancellation.revision, blocked.revision);
    assert.ok(await stop.isDisabled());
    const confirmed = await cancel.fetch({timeout});
    assert.equal(confirmed.status(), 200);
    assert.equal((await confirmed.json()).cancelled, true);
    await cancel.fulfill({response:confirmed});
    await stopped.waitFor();
    await delayed.abort();
    await progress.waitFor({state:"hidden"});
    await page.locator("#director-input:focus").waitFor();
    assert.equal(await input.inputValue(), originalText);
    assert.equal(await page.locator(".dh-turn").count(), 0);
    assert.equal(await retry.count(), 0);
    assert.equal((await post(cancellation)).cancelled, true);
    // Neither another chat nor an autosave is a valid target for this button.
    for (const other of [{...cancellation,chatId:general.chatId},
      {...cancellation,requestId:heldDraft.request().postDataJSON().requestId}]) {
      const denied = await ctx.request.post(api, {headers:{Origin:director},data:other,timeout});
      assert.equal(denied.status(), 409);
    }
    const late = await ctx.request.post(api, {headers:{Origin:director},data:blocked,timeout});
    assert.equal(late.status(), 409);

    // A reply committed before Stop won the race. Recover exactly that view
    // from the server, without displaying a false cancellation or retry.
    const corrected = "Какое сегодня число?";
    await input.fill(corrected);
    const updated = await intercept("say", () => send.click());
    assert.notEqual(updated.request().postDataJSON().requestId, blocked.requestId);
    const finished = await updated.fetch({timeout});
    assert.equal(finished.status(), 200);
    const lateStop = await intercept("cancel", () => stop.click());
    const settled = await lateStop.fetch({timeout});
    assert.equal(settled.status(), 200);
    const complete = await settled.json();
    assert.equal(complete.cancelled, false);
    assert.equal(complete.view.turns.length, 1);
    assert.equal(complete.view.turns[0].query, corrected);
    assert.equal(complete.view.turns[0].id, (await finished.json()).turns[0].id);
    assert.ok(!complete.view.projects.some(p => p.name === "Проверка остановки"));
    await lateStop.fulfill({response:settled});
    await received(corrected);
    await updated.abort();
    assert.equal(await stopped.count(), 0);
    assert.equal(await retry.count(), 0);

    const keep = "Новый черновик, пока жду ответ";
    await input.fill("Что ты умеешь?");
    const another = await intercept("say", () => send.click());
    await input.fill(keep);
    const lostStop = await intercept("cancel", () => stop.click());
    await lostStop.abort("connectionreset");
    await page.getByText("Сервер не подтвердил остановку.", {exact:false}).waitFor();
    assert.ok(await progress.isVisible());
    assert.ok(await stop.isEnabled());
    assert.equal(await stopped.count(), 0);
    await stop.click();
    await stopped.waitFor();
    await another.abort();
    assert.equal(await input.inputValue(), keep);
    await page.getByRole("button", {name:"Вернуть запрос",exact:true}).click();
    const restored = await input.inputValue();
    assert.ok(restored.includes(keep) && restored.includes("Что ты умеешь?"));
    assert.equal(await page.locator(".dh-turn").count(), 1);
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
    console.log("Stop before draft and delivery, motion, late commit, edited resend and newer draft OK");

    // Keep an unrelated task selected. Confirming the expense from its bubble
    // must not submit the whole review or infer "Проект 1" from "по проекту".
    const expenseProject = "Стенд расходов";
    const expenseRoom = await post({requestId:requestId(), cmd:{op:"project", value:{
      name:expenseProject, goal:"", aliases:[], members:{}, archived:false, clientId:null, dealId:null,
    }}});
    assert.ok(expenseRoom.projects.some(p => p.id === original.projectId && !p.archived));
    assert.notEqual(expenseRoom.projectId, original.projectId);
    const withTask = await say(expenseRoom, "Поставь мне перепроверить сумму завтра");
    assert.equal(withTask.items.length, 1);
    assert.equal(withTask.items[0].kind, "task");
    await page.goto(director + "/m?chat=" + withTask.chatId);
    await input.waitFor();
    const expense = "Запиши, что по проекту были расходы 29 числа 20000 рублей";
    await input.fill(expense);
    const expenseSend = await intercept("say", () => send.click());
    const expenseResponse = await expenseSend.fetch({timeout});
    assert.equal(expenseResponse.status(), 200);
    const proposed = await expenseResponse.json();
    assert.equal(proposed.items.length, 2);
    const fact = proposed.items.find(i => i.source === proposed.turns.at(-1).id);
    assert.equal(fact?.kind, "fact");
    assert.equal(fact.projectId, expenseRoom.projectId);
    assert.deepEqual(fact.missing, []);
    assert.match(fact.title, /29 числа 20000 рублей/);
    assert.deepEqual(proposed.records, withTask.records);
    assert.deepEqual(proposed.results, withTask.results);
    await expenseSend.fulfill({response:expenseResponse});
    await received(expense);
    const card = page.locator("#turn-" + fact.source + " .dh-chat-record");
    const confirmFact = card.getByRole("button", {name:"Подтвердить запись", exact:true});
    const editFact = card.getByRole("button", {name:"Изменить", exact:true});
    await confirmFact.waitFor();
    assert.ok(await confirmFact.isEnabled());
    assert.ok(await card.getByRole("button", {name:"Убрать", exact:true}).isEnabled());
    assert.ok((await card.innerText()).includes(expenseProject));
    assert.ok(!(await card.innerText()).includes("Проект 1"));
    const fold = page.locator(".dh-review .dh-fold");
    await fold.click();
    await page.locator(".dh-review footer").getByRole("button", {name:"Подтвердить · 2", exact:true}).waitFor();
    await fold.click();
    await editFact.click();
    const editor = page.getByRole("dialog");
    const wording = "Расходы 29 декабря 2026 года — 20 000 рублей";
    assert.equal(await editor.locator('select[name="project"]').inputValue(), expenseRoom.projectId);
    await editor.locator('textarea[name="title"]').fill(wording);
    await editor.getByRole("button", {name:"Сохранить черновик", exact:true}).click();
    await editor.waitFor({state:"hidden"});
    await card.getByText(wording, {exact:true}).waitFor();
    assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/expense-pending.png"});
    const confirmRoute = await intercept("confirm", () => confirmFact.click());
    const confirmData = confirmRoute.request().postDataJSON();
    assert.deepEqual(confirmData.cmd.ids, [fact.id]);
    const confirmResponse = await confirmRoute.fetch({timeout});
    assert.equal(confirmResponse.status(), 200);
    const saved = await confirmResponse.json();
    assert.deepEqual(saved.items, withTask.items);
    assert.deepEqual(saved.tasks, withTask.tasks);
    const newRecords = saved.records.filter(r => !withTask.records.some(old => old.id === r.id));
    assert.equal(newRecords.length, 1);
    const [record] = newRecords;
    assert.equal(record.kind, "fact");
    assert.equal(record.projectId, expenseRoom.projectId);
    assert.equal(record.title, wording);
    assert.equal(record.sourceId, fact.source);
    await confirmRoute.fulfill({response:confirmResponse});
    await confirmFact.waitFor({state:"hidden"});
    await pending.waitFor({state:"hidden"});
    const replay = await post(confirmData);
    assert.equal(replay.revision, saved.revision);
    assert.deepEqual(replay.records, saved.records);
    assert.deepEqual(replay.results, saved.results);
    await page.reload();
    await input.waitFor();
    await page.locator(".dh-result").getByText(wording, {exact:true}).waitFor();
    assert.equal(await confirmFact.count(), 0);
    if (process.env.RURIK_QA_SHOTS) await page.screenshot({path:".preview/expense-saved.png"});
    await fold.click();
    await page.locator(".dh-review footer").getByRole("button", {name:"Подтвердить · 1", exact:true}).waitFor();
    await fold.click();
    // A short typed confirmation cannot create the leftover task.
    await input.fill("Подтверждаю");
    await send.click();
    await page.getByText("Проверьте нужные пункты в разборе", {exact:false}).waitFor();
    await input.fill("");
    const solo = await post({requestId:requestId(), cmd:{op:"new",id:requestId(),projectId:expenseRoom.projectId}});
    await page.goto(director + "/m?chat=" + solo.chatId);
    await input.waitFor();
    const anotherFact = "Запиши, что по проекту были расходы 28 декабря 2026 года 5 000 рублей";
    await input.fill(anotherFact);
    await send.click();
    await page.getByRole("button",{name:"Подтвердить запись",exact:true}).waitFor();
    await input.fill("Подтверждаю");
    await send.click();
    await page.locator(".dh-result").getByText(/28 декабря 2026 года 5 000 рублей/).waitFor();
    await page.reload();
    await input.waitFor();
    assert.equal(await input.inputValue(),"");
    assert.equal(await page.locator(".dh-chat-record").count(),0);
    const verified = await post({requestId:requestId(), cmd:{op:"open",chatId:solo.chatId}});
    assert.equal(verified.records.filter(r => r.projectId === solo.projectId && r.title.includes("5 000 рублей")).length, 1);
    assert.deepEqual(verified.tasks, saved.tasks);
    assert.deepEqual(errors, []);
    console.log("Expense project, mobile editing, single-item confirmation, idempotent retry and reload OK");
  } finally {
    await page.close();
  }
}
