import { z } from "zod";
import { eq, and, isNull } from "drizzle-orm";
import { apiUser } from "@/server/api-auth";
import { db } from "@/db";
import { directorRecord as rec, directorChat as chat } from "@/db/schema";
import { envelope, DirectorError } from "@/lib/director/types";
import { admin, allowed, context, enabled, check } from "@/server/director/access";
import { cancelAnswer, handle, sessionKey } from "@/server/director/service";
import { upload } from "@/server/director/files";
import { redis } from "@/lib/redis";
import { serveFile } from "@/server/documents/serve";
import { storagePath, guessMime } from "@/server/documents/storage";
import { renderSpeech, speechReady } from "@/server/director/speech";
import { topicQuery } from "@/lib/director/topics";
import { searchTopics } from "@/server/director/topics";
import { directorOnly } from "@/lib/portal.mjs";
import { configureReview, projectReview, reviewSettings } from "@/server/director/review";
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });
const params = z.object({
  chat: z.uuid(),
  id: z.uuid(),
  name: z.string().min(1).max(240),
  folder: z.string().max(120),
});
async function auth(req: Request) {
  if (!enabled() || req.headers.get("sec-fetch-site") === "cross-site") return null;
  const origin = req.headers.get("origin");
  if (
    req.method === "POST" &&
    origin &&
    origin !== new URL(req.url).origin &&
    URL.parse(origin)?.host !== req.headers.get("host")
  )
    return null;
  const me = await apiUser(req);
  return me?.role === "admin" ? me : null;
}
export async function GET(req: Request) {
  const actor = await auth(req);
  if (!actor) return json({ error: "Нет доступа" }, 403);
  try {
    const url = new URL(req.url);
    if (url.searchParams.has("review")) {
      if (!directorOnly()) return json({ error: "Нет доступа" }, 403);
      if (url.searchParams.get("review") === "settings") return json(await reviewSettings(actor.id));
      const preview = url.searchParams.get("review") === "preview";
      if (!preview && url.searchParams.get("review") !== "projects") return json({ error: "Нет доступа" }, 403);
      try { return json(await projectReview(actor.id, preview)); }
      catch (e) {
        return e instanceof DirectorError ? json({ error: "Нет доступа" }, 403) :
          json({ error: "Не удалось загрузить проекты." }, 503);
      }
    }
    if (url.searchParams.has("status")) {
      const { localEnabled, resolveLocal } = await import("@/server/assistant/local-model");
      const { getSetting } = await import("@/lib/settings/store");
      const { whisperStatus } = await import("@/server/telegram/transcribe");
      const { value } = await getSetting("telegram");
      const st = whisperStatus(value.whisperModel, value.whisperDevice);
      const { codexEnabled } = await import("@/server/assistant/codex-model");
      const codex = codexEnabled();
      const enabled = codex || localEnabled();
      const model = codex ? { model: "Codex · запросы уходят в OpenAI" } : enabled ? await resolveLocal(true, AbortSignal.timeout(3500)).catch(()=>null) : null;
      const port = Number(process.env.RURIK_TTS_PORT);
      return json({model: model?.model || null, enabled, speech: st.binary && st.model && st.ffmpeg,
        tts: speechReady() || (Number.isInteger(port) && port > 1023 && port <= 65535),
        standalone: process.env.RURIK_PORTABLE === "1"});
    }
    if (url.searchParams.has("find")) {
      const q = z.string().trim().min(2).max(120).parse(url.searchParams.get("find")).toLowerCase();
      const chatId = z.uuid().parse(url.searchParams.get("chat"));
      const matches = await db.transaction(async (tx) => {
        await admin(tx, actor.id);
        const [row] = await tx
          .select()
          .from(chat)
          .where(and(eq(chat.id, chatId), eq(chat.createdBy, actor.id), isNull(chat.deletedAt)));
        check(row);
        const c = await context(tx, actor.id, await allowed(tx, actor.id, true), row.projectId, null);
        const out: Record<string, string> = {};
        for (const m of c.records.filter((m) => m.projectId === row.projectId)) {
          const i = m.body.toLowerCase().indexOf(q);
          if (i >= 0) out[m.id] = m.body.slice(Math.max(0, i - 75), i + 145);
        }
        return out;
      });
      return json({ matches });
    }
    const id = z.uuid().parse(url.searchParams.get("id"));
    const { r, m } = await db.transaction(async (tx) => {
      await admin(tx, actor.id);
      const c = await context(tx, actor.id, await allowed(tx, actor.id, true), null, null);
      const m = c.records.find((x) => x.id === id);
      check(m);
      const [r] = await tx
        .select()
        .from(rec)
        .where(and(eq(rec.id, id), isNull(rec.deletedAt)));
      check(r);
      return { r, m };
    });
    if (url.searchParams.has("text")) return json({ body: m.body, version: m.version });
    check(r.storageKey);
    const res = await serveFile(req, storagePath(r.storageKey), {
      inline: false,
      mime: guessMime(r.title),
      filename: r.title,
    });
    res.headers.set("Cache-Control", "private, no-store");
    return res;
  } catch {
    return json({ error: "Материал недоступен" }, 404);
  }
}
export async function POST(req: Request) {
  const actor = await auth(req);
  if (!actor) return json({ error: "Нет доступа" }, 403);
  try {
    const type = req.headers.get("content-type") || "";
    if (type === "application/octet-stream") {
      const args = params.parse(Object.fromEntries(new URL(req.url).searchParams));
      check(req.body);
      await upload(actor.id, args.chat, args.id, args.name, args.folder, req.body);
      return json({ ok: true });
    }
    check(type.startsWith("application/json") && Number(req.headers.get("content-length")) <= 500000);
    const raw = await req.json();
    if (raw?.op === "configure-review") {
      if (!directorOnly()) return json({ error: "Нет доступа" }, 403);
      const { viewerId } = z.strictObject({
        op: z.literal("configure-review"), viewerId: z.string().min(1).max(128).nullable(),
      }).parse(raw);
      await configureReview(actor.id, viewerId);
      return json({ ok: true });
    }
    if (raw?.op === "cancel") {
      const target = z.object({ chatId: z.uuid(), requestId: z.uuid(), revision: z.number().int().nonnegative() }).parse(raw);
      return json(await cancelAnswer(actor.id, target));
    }
    if (raw?.op === "topics") {
      const request=topicQuery.safeParse(raw);
      if (!request.success) return json({error:"Уточните тему и раздел поиска."},400);
      return json(await searchTopics(actor.id,request.data));
    }
    if (raw?.op === "test-model") {
      const { LocalError, testLocalModel } = await import("@/server/assistant/local-model");
      const { codexEnabled, CodexError, testCodex } = await import("@/server/assistant/codex-model");
      try { return json(await (codexEnabled() ? testCodex() : testLocalModel())); }
      catch (e) { return json({error:e instanceof LocalError || e instanceof CodexError ? e.message : "Не удалось проверить модель."},503); }
    }
    if (raw?.op === "voice") {
      const { chat, session, stop } = z.object({ chat: z.uuid(), session: z.uuid(), stop: z.boolean() }).parse(raw);
      const key = sessionKey(actor.id, session);
      if (stop) await redis().del(key);
      else await redis().set(key, chat, "EX", 180);
      return json({ ok: true });
    }
    if (raw?.op === "tts") {
      const text = z.string().trim().min(1).max(700).parse(raw.text);
      const port = Number(process.env.RURIK_TTS_PORT);
      if (!port && speechReady()) {
        const wav = await renderSpeech(text);
        check(wav, "Не удалось озвучить ответ. Повторите через несколько секунд.");
        return new Response(new Uint8Array(wav), {
          headers: { "Content-Type":"audio/wav", "Cache-Control":"private, no-store" },
        });
      }
      check(
        Number.isInteger(port) && port > 1023 && port <= 65535,
        "Локальный русский голос не установлен и сервер озвучки не настроен.",
      );
      const r = await fetch("http://127.0.0.1:" + port + "/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, language: "ru" }),
        signal: AbortSignal.timeout(15000),
        redirect: "error",
        cache: "no-store",
      });
      check(r.ok && r.body && r.headers.get("content-type")?.startsWith("audio/"), "Локальный синтез речи недоступен.");
      return new Response(r.body, {
        headers: { "Content-Type": r.headers.get("content-type")!, "Cache-Control": "no-store" },
      });
    }
    const data = envelope.parse(raw);
    const compactDraft = data.cmd.op === "draft" && req.headers.get("X-Rurik-Draft") === "compact";
    return json(await handle({ id: actor.id, name: actor.name }, data, compactDraft));
  } catch (e) {
    if (e instanceof z.ZodError) return json({ error: "Проверьте поля и размер текста. Максимум 80 000 знаков." }, 400);
    if (e instanceof DirectorError) return json({ error: e.message }, 409);
    return json({ error: "Не удалось завершить операцию. Обновите состояние или повторите запрос." }, 503);
  }
}
