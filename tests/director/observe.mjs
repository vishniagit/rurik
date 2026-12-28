import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
process.env.RURIK_DIRECTOR = "1";
const { boot } = await import("./fixture.mjs");
const { pg, handle, api } = await boot();
const call = (id, cmd, v) => handle({ id, name: id }, { cmd, requestId: randomUUID(), chatId: v?.chatId, revision: v?.revision });
const allow = (viewers) => pg.query(
  "insert into app_setting(key,value) values('directorObservers',$1) on conflict (key) do update set value=excluded.value", [{ viewers }]);
const counts = async () => (await pg.query(`select (select count(*) from director_chat) c,(select count(*) from director_turn) t,
  (select max(updated_at) from director_chat) u,(select count(*) from task) k,(select count(*) from director_record) r`)).rows[0];
try {
  // «alt» is the owner, «me» the observer. Both have the administrator role.
  await assert.rejects(api.observe("me", "alt"), /Нет доступа/);
  assert.deepEqual(await api.observedOwners("me"), []);
  await allow({ me: ["alt", "me", "iv"] });
  assert.deepEqual(await api.observedOwners("me"), [{ id: "alt", name: "Анна" }]);
  let before = await counts();
  const empty = await api.observe("me", "alt");
  assert.equal(empty.chatId, null);
  assert.deepEqual(empty.turns, []);
  assert.deepEqual(await counts(), before, "viewing an empty cabinet must not start a chat");

  let v = await call("alt", { op: "project", value: { name: "Склад", goal: "", aliases: [], members: {}, clientId: null, dealId: null, archived: false } });
  v = await call("alt", { op: "material", title: "Смета", folder: "", body: "x".repeat(400) + "\nИТОГО" }, v);
  v = await call("alt", { op: "say", text: "Поставь мне проверить смету завтра" }, v);
  v = await call("alt", { op: "confirm", ids: v.items.map((i) => i.id) }, v);
  v = await call("alt", { op: "draft", text: "НЕ-ОТПРАВЛЕНО" }, v);
  await pg.query("insert into task(title,assignee_id,created_by,is_private) values('ЛИЧНОЕ-ДЕЛО','alt','alt',true)");
  await pg.query("insert into app_setting(key,value,secret) values('directorBot',$1,'BOT-SECRET')", [{ enabled: true, ownerId: "alt", botUsername: "BOT-NAME" }]);
  assert.ok((await call("alt", { op: "open", chatId: v.chatId })).tasks.some((t) => t.title === "ЛИЧНОЕ-ДЕЛО"));

  before = await counts();
  const seen = await api.observe("me", "alt", v.chatId);
  assert.equal(seen.owner.name, "Анна");
  assert.ok(seen.turns.some((t) => t.query === "Поставь мне проверить смету завтра"));
  assert.ok(seen.tasks.some((t) => t.assignee === "alt" && /смет/i.test(t.title)));
  assert.deepEqual(seen.projects.map((p) => p.name), ["Склад"]);
  assert.doesNotMatch(JSON.stringify(seen), /НЕ-ОТПРАВЛЕНО|ЛИЧНОЕ-ДЕЛО|BOT-SECRET|BOT-NAME|revision|storage/);
  const record = seen.records.find((r) => r.title === "Смета");
  assert.equal(record.body.length, 220);
  assert.match((await api.observedRecord("me", "alt", record.id)).body, /ИТОГО/);
  assert.deepEqual(await counts(), before, "viewing must not change anything");

  // The view is one-way, and it does not open the owner's cabinet through the ordinary, writable service.
  await assert.rejects(api.observe("alt", "me"), /Нет доступа/);
  await assert.rejects(api.observe("me", "iv"), /Нет доступа/);
  await assert.rejects(call("me", { op: "say", text: "Чужая запись" }, v));
  await assert.rejects(call("me", { op: "open", chatId: v.chatId }));
  const own = await call("me", { op: "open" });
  await assert.rejects(api.observe("me", "alt", own.chatId), undefined, "a chat of a third cabinet stays closed");

  // PostgreSQL refuses a write in this kind of transaction.
  const { sql } = createRequire(import.meta.url)("drizzle-orm");
  await assert.rejects(global.__db.transaction((tx) => tx.execute(sql`update director_chat set name='x'`), { accessMode: "read only" }));

  await pg.query("update \"user\" set role='manager' where id='me'");
  await assert.rejects(api.observe("me", "alt"));
  await pg.query("update \"user\" set role='admin' where id='me'");
  await allow({});
  await assert.rejects(api.observe("me", "alt"), /Нет доступа/);
  await assert.rejects(api.observedRecord("me", "alt", record.id), /Нет доступа/);
  console.log("OBSERVE PASS · named viewers only, nothing written, private tasks, drafts and bot data hidden, revocation");
} finally {
  await pg.close();
}
