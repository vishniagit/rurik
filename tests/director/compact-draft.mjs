import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { boot } from "./fixture.mjs";

process.env.RURIK_SURFACE = "director";
const { pg, handle, api } = await boot();
const owner = { id: "me", name: "Денис" };
const other = { id: "alt", name: "Анна" };
const compact = (request, actor = owner) => api.handle(actor, api.envelope.parse(request), true);
const draft = ({ chatId, revision }, text) => ({
  requestId: randomUUID(), chatId, revision, cmd: { op: "draft", text },
});
try {
  const first = await handle(owner, { requestId: randomUUID(), cmd: { op: "open" } });
  const request = draft(first, "Сверить план");
  const ack = await compact(request);
  assert.deepEqual(ack, {
    draft: true, input: request.cmd.text, chatId: first.chatId, revision: first.revision + 1,
  });
  assert.deepEqual(await compact(request), ack);
  await assert.rejects(compact({ ...request, cmd: { op: "draft", text: "Другой текст" } }));
  await assert.rejects(compact(draft(first, "Устаревший текст")), /Версия изменилась/);
  await assert.rejects(compact(draft(ack, "Чужой чат"), other));
  const full = await handle(owner, request);
  assert.equal(full.input, ack.input);
  assert.equal(full.revision, ack.revision);
  assert.ok(Array.isArray(full.tasks) && Array.isArray(full.turns));
  assert.equal((await pg.query("select count(*)::int as n from director_turn where finished")).rows[0].n, 1);
  const cleared = await handle(owner, draft(full, ""));
  assert.equal(cleared.input, "");
  assert.equal(cleared.revision, ack.revision + 1);
  await assert.rejects(compact(request), /Версия изменилась/);
  const current = await compact({ requestId: randomUUID(), cmd: { op: "open", chatId: first.chatId } });
  assert.equal(current.input, "");
  assert.deepEqual(current.items, full.items);

  const project = await handle(owner, {
    requestId: randomUUID(),
    cmd: { op: "project", value: {
      name: "Группа", goal: "", aliases: [], members: { alt: "read" }, archived: false, dealId: null, clientId: null,
    } },
  });
  const shared = await handle(other, {
    requestId: randomUUID(), cmd: { op: "open", projectId: project.projectId },
  });
  const previous = draft(shared, "Мой текст");
  const saved = await compact(previous, other);
  await pg.query("update director_project set members='{}'::jsonb where id=$1", [project.projectId]);
  await assert.rejects(compact(previous, other));
  await assert.rejects(compact(draft(saved, "Доступ отозван"), other));
  console.log("Compact draft PASS · replay, stale revision, compatibility, ownership and revocation");
  console.log("JSON bytes in fixture, full / compact:", Buffer.byteLength(JSON.stringify(full)), Buffer.byteLength(JSON.stringify(ack)));
} finally {
  await pg.close();
}
