import { z } from "zod";
import { apiUser } from "@/server/api-auth";
import { AssistantError, askAssistant } from "@/server/assistant/core";

const body = z.object({ chatId: z.string().uuid().nullable().optional(), message: z.string().min(1).max(4000) });

/** Server-sent events: `status` while tools run, then `answer` (or `error`). */
export async function POST(req: Request) {
  const u = await apiUser(req);
  if (!u) return new Response("Unauthorized", { status: 401 });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return new Response("Bad request", { status: 400 });
  const me = { id: u.id, name: u.name, role: (u.role === "admin" ? "admin" : "manager") as "admin" | "manager" };
  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (event: string, data: unknown) => controller.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      const ping = setInterval(() => controller.enqueue(enc.encode(": ping\n\n")), 15_000);
      try {
        const r = await askAssistant({ me, chatId: parsed.data.chatId ?? null, message: parsed.data.message, onStatus: (label) => send("status", { label }) });
        send("answer", r);
      } catch (e) {
        const msg = e instanceof AssistantError ? e.message : `Не удалось получить ответ: ${(e as Error).message}`.slice(0, 400);
        console.error("assistant failed", e);
        send("error", { message: msg });
      } finally {
        clearInterval(ping);
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
