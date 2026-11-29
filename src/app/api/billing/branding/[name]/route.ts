import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { apiUser } from "@/server/api-auth";
import { BRANDING } from "@/server/billing/render";

export async function GET(req: Request, ctx: RouteContext<"/api/billing/branding/[name]">) {
  if (!(await apiUser(req))) return new Response("Unauthorized", { status: 401 });
  const { name } = await ctx.params;
  if (name !== "logo" && name !== "stamp" && name !== "sign") return new Response("Not found", { status: 404 });
  const path = BRANDING(name);
  if (!existsSync(path)) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(await readFile(path)), { headers: { "content-type": "image/png", "cache-control": "private, no-store" } });
}
