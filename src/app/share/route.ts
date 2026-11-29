import { Readable } from "node:stream";
import { apiUser } from "@/server/api-auth";
import { storeDocument, UploadError } from "@/server/documents/service";
import { createInboxItem } from "@/server/inbox/create";

/** Web Share Target: «Поделиться → Рюрик» on a phone posts here; everything becomes one item in «Входящие». */
export async function POST(req: Request) {
  const u = await apiUser(req);
  // Relative Location: the app may be reached by IP, domain or localhost — stay on the same origin.
  const go = (path: string) => new Response(null, { status: 303, headers: { location: path } });
  if (!u) return go("/login?next=/inbox");
  if (u.role === "observer") return go("/dashboard?readonly=1");
  const form = await req.formData().catch(() => null);
  if (!form) return go("/inbox");
  const title = String(form.get("title") ?? "").trim();
  const text = String(form.get("text") ?? "").trim();
  const url = String(form.get("url") ?? "").trim();
  const documentIds: string[] = [];
  const errors: string[] = [];
  for (const f of form.getAll("files")) {
    if (!(f instanceof File) || !f.size) continue;
    try {
      documentIds.push(await storeDocument({
        stream: Readable.fromWeb(f.stream() as import("node:stream/web").ReadableStream), filename: f.name || "файл", mime: f.type || null, userId: u.id, source: "upload",
      }));
    } catch (e) {
      errors.push(e instanceof UploadError ? e.message : `${f.name}: не сохранён`);
    }
  }
  const body = [text, url && !text.includes(url) ? url : "", errors.length ? `Не сохранены: ${errors.join("; ")}` : ""].filter(Boolean).join("\n\n");
  if (!body && !documentIds.length) return go("/inbox?compose=1");
  const id = await createInboxItem({
    source: documentIds.length && !body ? "document" : "manual", title: title || (text ? text.split("\n")[0].slice(0, 120) : `Файлы с телефона (${documentIds.length})`),
    body, documentIds, userId: u.id, fromLabel: `Поделились с телефона · ${u.name}`,
  });
  return go(`/inbox/${id}`);
}
