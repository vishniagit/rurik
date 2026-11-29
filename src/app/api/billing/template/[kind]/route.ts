import { apiUser } from "@/server/api-auth";
import { defaultTemplate, templateFor } from "@/server/billing/render";
import { getSetting } from "@/lib/settings/store";

const KINDS = ["quote", "invoice", "act", "contract"] as const;

/** Download the active (custom or built-in) DOCX template; `?default=1` — the built-in one. Admins only. */
export async function GET(req: Request, ctx: RouteContext<"/api/billing/template/[kind]">) {
  const user = await apiUser(req);
  if (!user) return new Response("Unauthorized", { status: 401 });
  if (user.role !== "admin") return new Response("Forbidden", { status: 403 });
  const { kind } = await ctx.params;
  if (!KINDS.includes(kind as (typeof KINDS)[number])) return new Response("Not found", { status: 404 });
  const k = kind as (typeof KINDS)[number];
  const useDefault = new URL(req.url).searchParams.get("default") === "1";
  const custom = !!(await getSetting("billing")).value.customTemplates[k];
  const buf = useDefault ? await defaultTemplate(k) : await templateFor(k, custom);
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": `attachment; filename="ryurik-${k}.docx"`,
      "cache-control": "private, no-store",
    },
  });
}
