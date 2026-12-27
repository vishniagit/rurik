// Minimal Telegram Bot API stand-in for e2e (TELEGRAM_API_ROOT=http://127.0.0.1:3198).
// Test control: POST /test/update (push an update), GET /test/sent (what the bot sent), POST /test/reset.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

const PORT = 3198;
const TOKEN = "123456789:AAH-test-token-abcdefghijklmnopqrstu";
const CLIENT_TOKEN = "987654321:AAH-client-bot-token-abcdefghijklmn";
let updates = [];
let waiters = [];
let clientUpdates = [];
let clientWaiters = [];
let sent = [];
let nextUpdateId = 1;
let nextMsgId = 1000;
const files = { "voice-1": "tests/fixtures/voice.ogg" };

const json = (res, code, obj) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(obj)); };
const ok = (res, result) => json(res, 200, { ok: true, result });
const flush = () => { const w = waiters; waiters = []; for (const f of w) f(); };

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const url = new URL(req.url, "http://x");
    if (url.pathname === "/test/update") { updates.push({ update_id: nextUpdateId++, ...JSON.parse(raw) }); flush(); return ok(res, true); }
    if (url.pathname === "/test/client-update") {
      clientUpdates.push({ update_id: nextUpdateId++, ...JSON.parse(raw) });
      const w = clientWaiters; clientWaiters = []; for (const f of w) f();
      return ok(res, true);
    }
    if (url.pathname === "/test/sent") return ok(res, sent);
    if (url.pathname === "/test/reset") { updates = []; sent = []; return ok(res, true); }
    const fm = /^\/file\/bot([^/]+)\/(.+)$/.exec(url.pathname);
    if (fm) {
      if (fm[1] !== TOKEN || !files[fm[2]]) return json(res, 404, { ok: false });
      res.writeHead(200, { "content-type": "application/octet-stream" });
      return res.end(readFileSync(files[fm[2]]));
    }
    const m = /^\/bot([^/]+)\/(\w+)$/.exec(url.pathname);
    if (!m) return json(res, 404, { ok: false, error_code: 404, description: "Not Found" });
    if (m[1] !== TOKEN && m[1] !== CLIENT_TOKEN) return json(res, 401, { ok: false, error_code: 401, description: "Unauthorized" });
    const isClient = m[1] === CLIENT_TOKEN;
    let p = {};
    try { p = raw ? JSON.parse(raw) : Object.fromEntries(url.searchParams); } catch { p = {}; }
    switch (m[2]) {
      case "getMe": return ok(res, isClient ? { id: 987654321, is_bot: true, first_name: "Компания тест", username: "company_test_bot" } : { id: 123456789, is_bot: true, first_name: "Рюрик тест", username: "ryurik_test_bot" });
      case "getWebhookInfo": return ok(res, { url: "", pending_update_count: 0 });
      case "setMyCommands": case "deleteWebhook": case "sendChatAction": return ok(res, true);
      case "getUpdates": {
        if (isClient) {
          const offset = Number(p.offset ?? 0);
          clientUpdates = clientUpdates.filter((u) => u.update_id >= offset);
          if (clientUpdates.length) return ok(res, clientUpdates);
          const t = setTimeout(() => { clientWaiters = clientWaiters.filter((w) => w !== done); ok(res, []); }, Math.min(Number(p.timeout ?? 1), 2) * 1000);
          const done = () => { clearTimeout(t); ok(res, clientUpdates.filter((u) => u.update_id >= offset)); };
          clientWaiters.push(done);
          return;
        }
        const offset = Number(p.offset ?? 0);
        updates = updates.filter((u) => u.update_id >= offset);
        if (updates.length) return ok(res, updates);
        const t = setTimeout(() => { waiters = waiters.filter((w) => w !== done); ok(res, []); }, Math.min(Number(p.timeout ?? 1), 2) * 1000);
        const done = () => { clearTimeout(t); ok(res, updates.filter((u) => u.update_id >= offset)); };
        waiters.push(done);
        return;
      }
      case "sendMessage": {
        const msg = { message_id: nextMsgId++, chat: { id: Number(p.chat_id), type: "private" }, date: Math.floor(Date.now() / 1000), text: p.text, reply_markup: p.reply_markup };
        sent.push({ method: "sendMessage", bot: isClient ? "client" : "team", ...msg });
        return ok(res, msg);
      }
      case "editMessageText": {
        sent.push({ method: "editMessageText", message_id: Number(p.message_id), chat: { id: Number(p.chat_id) }, text: p.text, reply_markup: p.reply_markup });
        return ok(res, { message_id: Number(p.message_id), chat: { id: Number(p.chat_id), type: "private" }, date: 0, text: p.text });
      }
      case "answerCallbackQuery": sent.push({ method: "answerCallbackQuery", text: p.text }); return ok(res, true);
      case "getFile": return ok(res, { file_id: p.file_id, file_unique_id: p.file_id, file_path: p.file_id });
      default: return ok(res, true);
    }
  });
}).listen(PORT, "127.0.0.1", () => console.log(`fake telegram listening ${PORT}`));
