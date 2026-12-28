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
      const op = body?.cmd?.op;
      if (op === "say") sent.push(body);
      const capture = held.get(op);
      if (!capture) return route.continue();
      held.delete(op);
      capture(route);
    });
    await page.goto(director + "/m", { waitUntil: "domcontentloaded" });
    const input = page.locator("#director-input");
    const send = page.getByRole("button", { name: "Отправить", exact: true });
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
      assert.ok(await send.isDisabled());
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
    assert.ok(await send.isDisabled());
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
  } finally {
    await page.close();
  }
}
