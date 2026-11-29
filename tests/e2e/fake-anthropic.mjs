// Minimal stand-in for the Anthropic Messages API used by e2e (ANTHROPIC_BASE_URL=http://127.0.0.1:3199).
import { createServer } from "node:http";

const PORT = Number(process.env.FAKE_ANTHROPIC_PORT ?? 3199);
const tomorrow = () => {
  const d = new Date(Date.now() + 86_400_000);
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(d);
};

function suggest(text) {
  const m = /Список клиентов \(JSON\):\n(\[.*?\])\n/s.exec(text);
  const clients = m ? JSON.parse(m[1]) : [];
  const body = text.split("Тема:").slice(1).join("Тема:");
  const hit = clients.find((c) => body.toLowerCase().includes(c.name.toLowerCase()));
  const actions = [{ type: "task", title: "Подготовить коммерческое предложение", details: null, date: tomorrow(), time: null, amount: null }];
  if (/встреч/i.test(body)) actions.push({ type: "event", title: "Встреча с клиентом", details: null, date: tomorrow(), time: "15:00", amount: null });
  if (/важно|запомни/i.test(body)) actions.push({ type: "note", title: "Клиент предпочитает доставку по утрам", details: null, date: null, time: null, amount: null });
  return {
    summary: hit ? `Клиент ${hit.name} просит коммерческое предложение.` : "Новый контрагент просит коммерческое предложение.",
    category: "request", urgency: "normal",
    client: hit
      ? { match: "existing", clientId: hit.id, confidence: 0.95, name: hit.name, inn: null, email: null, phone: null }
      : { match: "new", clientId: null, confidence: 0.6, name: "ООО Новый Контрагент", inn: null, email: null, phone: null },
    contactPerson: { name: "Иван", position: null, email: null, phone: null },
    actions,
    replyDraft: null,
  };
}

// ---- DaData stand-in (DADATA_API_ROOT=http://127.0.0.1:3199/dadata) ----
const DADATA_KEY = "0123456789abcdef0123456789abcdef01234567";
const PARTIES = {
  "7707083893": { name: "ПАО Сбербанк", full: "Публичное акционерное общество «Сбербанк России»", kpp: "773601001", ogrn: "1027700132195", status: "ACTIVE", director: "Греф Герман Оскарович", post: "Президент, председатель правления" },
  "7701234567": { name: "ООО «Реестровый»", full: "Общество с ограниченной ответственностью «Реестровый»", kpp: "770101001", ogrn: "1167746000001", status: "ACTIVE", director: "Петров Пётр Петрович", post: "Генеральный директор" },
  "7714000001": { name: "ООО «Реестровый»", full: "Общество с ограниченной ответственностью «Реестровый»", kpp: "771401001", ogrn: "1167746000011", status: "ACTIVE", director: "Петров Пётр Петрович", post: "Генеральный директор" },
  "7714000002": { name: "ООО «Финансовый Клиент»", full: "Общество с ограниченной ответственностью «Финансовый Клиент»", kpp: "771401002", ogrn: "1167746000012", status: "ACTIVE", director: "Финансов Фёдор", post: "Генеральный директор" },
  "7709999999": { name: "ООО «Закрытый»", full: "Общество с ограниченной ответственностью «Закрытый»", kpp: "770901001", ogrn: "1167746000002", status: "LIQUIDATED", director: "Сидоров Сидор", post: "Ликвидатор" },
};
function dadata(path, body, auth, send) {
  if (auth !== `Token ${DADATA_KEY}`) return send(403, { message: "Forbidden" });
  if (path.endsWith("/findById/party")) {
    const p = PARTIES[String(body.query)];
    return send(200, { suggestions: p ? [{ value: p.name, data: { type: "LEGAL", inn: body.query, kpp: p.kpp, ogrn: p.ogrn, okved: "62.01",
      name: { short_with_opf: p.name, full_with_opf: p.full }, address: { value: "г Москва, ул Тестовая, д 1", unrestricted_value: "123456, г Москва, ул Тестовая, д 1" },
      management: { name: p.director, post: p.post }, state: { status: p.status, liquidation_date: p.status === "LIQUIDATED" ? 1764547200000 : null } } }] : [] });
  }
  if (path.endsWith("/findById/bank")) {
    return send(200, { suggestions: body.query === "044525225" ? [{ value: "ПАО Сбербанк", data: { bic: "044525225", correspondent_account: "30101810400000000225", name: { payment: "ПАО СБЕРБАНК" } } }] : [] });
  }
  return send(404, {});
}

// ---- Assistant (tool use) ----
function lastUser(body) {
  const m = [...(body.messages ?? [])].reverse().find((x) => x.role === "user");
  return m;
}
function assistantReply(body) {
  const last = lastUser(body);
  const blocks = Array.isArray(last?.content) ? last.content : [{ type: "text", text: String(last?.content ?? "") }];
  const results = blocks.filter((b) => b.type === "tool_result");
  const tool = (name, input) => ({ id: "msg_fake_tool", type: "message", role: "assistant", model: body.model, stop_reason: "tool_use", stop_sequence: null,
    content: [{ type: "text", text: "Смотрю в базе." }, { type: "tool_use", id: `toolu_${Math.random().toString(36).slice(2, 10)}`, name, input }], usage: { input_tokens: 900, output_tokens: 40 } });
  const text = (t) => ({ id: "msg_fake_text", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
    content: [{ type: "text", text: t }], usage: { input_tokens: 1500, output_tokens: 120 } });
  if (!results.length) {
    const q = blocks.map((b) => b.text ?? "").join(" ");
    if (/просроч/i.test(q)) return tool("list_invoices", { state: "overdue", kind: "invoice" });
    if (/задач/i.test(q) && /постав|создай/i.test(q)) return tool("propose_task", { title: "Позвонить клиенту по оплате", dueDate: null, clientId: null, dealId: null, details: "Из помощника" });
    const word = (/«([^»]+)»/.exec(q) ?? /с\s+([А-ЯЁ][\wа-яё-]+)/.exec(q) ?? [null, q.split(/\s+/).at(-1)])[1];
    return tool("search", { query: String(word).replace(/[?!.]/g, "") });
  }
  const r = results.map((b) => (typeof b.content === "string" ? b.content : (b.content ?? []).map((c) => c.text ?? "").join(""))).join("\n");
  if (/Предложение показано/.test(r)) return text("Подготовил задачу — подтвердите её ниже.");
  const link = /"link":"(\/[^"]+)"/.exec(r);
  const name = /"(?:client|name)":"([^"]+)"/.exec(r);
  const id = /"id":"([0-9a-f-]{36})"/.exec(r);
  if (link && name) return text(`Нашёл: [${name[1]}](${link[1]}). Всего записей: ${(r.match(/"id":/g) ?? []).length}.`);
  if (id && name) return text(`Нашёл клиента [${name[1]}](/clients/${id[1]}).`);
  return text("Ничего не нашёл по этому запросу.");
}

// What the next voice commands are understood as (POST /test/voice sets it).
const UNKNOWN_VOICE = { intent: "unknown", client: null, title: "", date: null, time: null, durationMin: null };
let voiceReply = UNKNOWN_VOICE;
const plain = (model, text) => ({ id: "msg_fake_p", type: "message", role: "assistant", model, stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text }], usage: { input_tokens: 500, output_tokens: 60 } });

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json", "request-id": "req_fake" }); res.end(JSON.stringify(obj)); };
    if (req.url === "/test/voice") { voiceReply = raw ? JSON.parse(raw) : UNKNOWN_VOICE; return send(200, { ok: true }); }
    if (req.url.startsWith("/dadata/")) return dadata(req.url, JSON.parse(raw || "{}"), req.headers.authorization, send);
    const key = req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (key !== "sk-ant-test-key-0123456789abcdefghij") return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
    if (req.method === "GET" && req.url.startsWith("/v1/models/")) {
      const id = decodeURIComponent(req.url.split("/v1/models/")[1].split("?")[0]);
      return send(200, { type: "model", id, display_name: "Claude (fake)", created_at: "2026-01-01T00:00:00Z" });
    }
    if (req.method === "POST" && req.url.startsWith("/v1/messages")) {
      const body = JSON.parse(raw || "{}");
      const sys = typeof body.system === "string" ? body.system : (body.system ?? []).map((b) => b.text).join("\n");
      if (Array.isArray(body.tools) && body.tools.length && /помощник в CRM «Рюрик»/.test(sys)) return send(200, assistantReply(body));
      if (/раскладываешь файлы/.test(sys)) {
        // «Про клиента: <название>. точно|неуверен» in the file decides the answer.
        const said = String(body.messages?.[0]?.content ?? "");
        const list = /Клиенты \(JSON\):\n(\[.*?\])\n/s.exec(said);
        const hint = /Про клиента: ([^.\n]+)\. (точно|неуверен)/.exec(said);
        const hit = hint && list ? JSON.parse(list[1]).find((c) => c.name.startsWith(hint[1])) : null;
        const confidence = hit ? (hint[2] === "точно" ? 0.95 : 0.55) : 0;
        return send(200, plain(body.model, JSON.stringify({ clientId: hit?.id ?? null, confidence, reason: hit ? "по смыслу текста" : "клиент не назван", summary: "Сводка файла для проверки.", category: /консультац/i.test(said) ? "Консультации" : "Материалы" })));
      }
      if (/разбираешь голосовые команды/.test(sys)) return send(200, plain(body.model, JSON.stringify(voiceReply)));
      if (/пишешь ответы клиентам/.test(sys)) {
        const said = String(body.messages?.[0]?.content ?? "");
        const kb = /## ([^\n]+)/.exec(said);
        const hint = /Что нужно ответить \(указание сотрудника\): ([^\n]+)/.exec(said);
        return send(200, plain(body.model, `Здравствуйте! Черновик ответа.${hint ? ` По указанию: ${hint[1]}.` : ""}${kb ? ` По статье: ${kb[1]}.` : ""}`));
      }
      if (/извлекаешь условия из договоров/.test(sys)) {
        const end = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Moscow" }).format(new Date(Date.now() + 20 * 86_400_000));
        const terms = { isContract: true, number: "7/2026", signedOn: "2026-01-15", endsOn: end, autoRenewal: true, noticeDays: 30, amount: 480000, counterparty: "ООО Арендатор", counterpartyInn: null, subject: "Аренда офиса" };
        return send(200, { id: "msg_fake_c", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null, content: [{ type: "text", text: JSON.stringify(terms) }], usage: { input_tokens: 800, output_tokens: 90 } });
      }
      const content = body.messages?.[0]?.content ?? [];
      const text = typeof content === "string" ? content : content.map((b) => (b.type === "text" ? b.text : "")).join("\n");
      const out = text.includes("Данные о клиенте") ? "• Клиент в работе, открыта одна сделка.\n• Следующий шаг: позвонить и согласовать спецификацию." : JSON.stringify(suggest(text));
      return send(200, {
        id: "msg_fake", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: out }], usage: { input_tokens: 1200, output_tokens: 180 },
      });
    }
    send(404, { type: "error", error: { type: "not_found_error", message: req.url } });
  });
}).listen(PORT, "127.0.0.1", () => console.log(`fake anthropic listening ${PORT}`));
