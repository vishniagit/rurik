// Chat create/delete: service rules on a throwaway database.
import assert from "node:assert/strict";
import { boot } from "./fixture.mjs";
const { pg, handle } = await boot();
const me = { id: "me", name: "Денис" },
  alt = { id: "alt", name: "Анна" };
const run = (who, cmd, v) =>
  handle(who, { cmd, chatId: v?.chatId, revision: v?.revision, requestId: crypto.randomUUID() });
const value = { name: "Склад", goal: "", aliases: [], members: {}, clientId: null, dealId: null, archived: false };
const project = (await run(me, { op: "project", value })).projectId;
const first = await run(me, { op: "open", projectId: project });
const second = await run(me, { op: "new", id: crypto.randomUUID(), projectId: project });
const saved = await run(me, { op: "say", text: "Решили запускать сначала одну зону", voice: true }, second);
await run(me, { op: "confirm", ids: saved.items.map((i) => i.id) }, saved);
const other = await run(alt, { op: "open" });
const foreign = await run(me, { op: "new", id: crypto.randomUUID(), projectId: null });

// Another owner can neither delete a chat nor learn that it exists.
await assert.rejects(run(alt, { op: "delete", id: second.chatId }, other), /недоступен/);
// Deleting a background chat keeps the open one.
let v = await run(me, { op: "delete", id: foreign.chatId }, second);
assert.equal(v.chatId, second.chatId);
assert.ok(!v.chats.some((c) => c.id === foreign.chatId));
// Deleting the open chat moves to another chat of the same project and keeps its memory.
v = await run(me, { op: "delete", id: second.chatId }, second);
assert.equal(v.chatId, first.chatId);
assert.equal(v.projectId, project);
assert.ok(v.records.some((r) => /одну зону/.test(r.title + r.body)));
// A repeat is harmless; stale pages and the bot continue in the same project, stale writes do not.
await run(me, { op: "delete", id: second.chatId }, second);
assert.equal((await run(me, { op: "open", chatId: second.chatId })).chatId, first.chatId);
await assert.rejects(run(me, { op: "say", text: "Проверка" }, second), /недоступен/);
// Deleting the last chat leaves a fresh one in the project.
v = await run(me, { op: "delete", id: first.chatId }, first);
assert.equal(v.projectId, project);
assert.equal(v.turns.length, 0);
assert.notEqual(v.chatId, first.chatId);
assert.equal((await pg.query("select count(*)::int as n from director_chat where deleted_at is not null")).rows[0].n, 3);
console.log("PASS chat deletion");
await pg.close();
process.exit(0);
