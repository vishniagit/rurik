import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { documentVersion } from "@/db/schema";
import { apiUser } from "@/server/api-auth";
import { documentInScope } from "@/server/scope";
import { latestVersion } from "@/server/documents/service";
import { serveFile } from "@/server/documents/serve";
import { storagePath } from "@/server/documents/storage";

export async function GET(req: Request, ctx: RouteContext<"/api/documents/[id]/file">) {
  const u = await apiUser(req);
  if (!u) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  if (/^[0-9a-f-]{36}$/.test(id) && !(await documentInScope({ id: u.id, role: u.role ?? "manager" }, id))) return new Response("Not found", { status: 404 });
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  const url = new URL(req.url);
  const v = Number(url.searchParams.get("v") ?? 0);
  const latest = await latestVersion(id);
  if (!latest) return new Response("Not found", { status: 404 });
  let ver = latest.version;
  if (v && v !== latest.version.version) {
    const [old] = await db.select().from(documentVersion).where(and(eq(documentVersion.documentId, id), eq(documentVersion.version, v)));
    if (!old) return new Response("Not found", { status: 404 });
    ver = old;
  }
  return serveFile(req, storagePath(ver.storageKey), { mime: ver.mime, filename: ver.filename, inline: url.searchParams.get("inline") === "1" });
}
