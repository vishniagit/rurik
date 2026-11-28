import { apiUser } from "@/server/api-auth";
import { serveFile } from "@/server/documents/serve";
import { derivedPath, fileExists } from "@/server/documents/storage";
import { latestVersion } from "@/server/documents/service";

export async function GET(req: Request, ctx: RouteContext<"/api/documents/[id]/preview">) {
  if (!(await apiUser(req))) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await latestVersion(id))) return new Response("Not found", { status: 404 });
  const p = derivedPath(id, "preview.pdf");
  if (!(await fileExists(p))) return new Response("Not found", { status: 404 });
  return serveFile(req, p, { mime: "application/pdf", filename: "preview.pdf", inline: true });
}
