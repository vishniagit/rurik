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

createServer((req, res) => {
  let raw = "";
  req.on("data", (c) => (raw += c));
  req.on("end", () => {
    const send = (code, obj) => { res.writeHead(code, { "content-type": "application/json", "request-id": "req_fake" }); res.end(JSON.stringify(obj)); };
    const key = req.headers["x-api-key"] ?? String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, "");
    if (key !== "sk-ant-test-key-0123456789abcdefghij") return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
    if (req.method === "GET" && req.url.startsWith("/v1/models/")) {
      const id = decodeURIComponent(req.url.split("/v1/models/")[1].split("?")[0]);
      return send(200, { type: "model", id, display_name: "Claude (fake)", created_at: "2026-01-01T00:00:00Z" });
    }
    if (req.method === "POST" && req.url.startsWith("/v1/messages")) {
      const body = JSON.parse(raw || "{}");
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
