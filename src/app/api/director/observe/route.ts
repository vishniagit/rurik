import { apiUser } from "@/server/api-auth";
import { enabled } from "@/server/director/access";
import { observe, observedRecord } from "@/server/director/observe";
import { observeQuery } from "@/lib/director/observe";
import { DirectorError } from "@/lib/director/types";

const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "private, no-store" } });

// Another cabinet, for viewing only. There is deliberately no POST here.
export async function GET(req: Request) {
  if (!enabled() || req.headers.get("sec-fetch-site") === "cross-site") return json({ error: "Нет доступа" }, 403);
  const me = await apiUser(req);
  if (me?.role !== "admin") return json({ error: "Нет доступа" }, 403);
  const query = observeQuery.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!query.success) return json({ error: "Проверьте адрес страницы." }, 400);
  const { owner, chat, record } = query.data;
  try {
    return json(record ? await observedRecord(me.id, owner, record) : await observe(me.id, owner, chat));
  } catch (e) {
    if (e instanceof DirectorError) return json({ error: e.message }, 403);
    return json({ error: "Не удалось открыть кабинет. Повторите через минуту." }, 503);
  }
}
