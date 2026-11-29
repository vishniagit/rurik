import { apiUser } from "@/server/api-auth";
import { billingInScope } from "@/server/scope";
import { renderDocxOnly } from "@/server/billing/service";

export async function GET(req: Request, ctx: RouteContext<"/api/billing/[id]/docx">) {
  const u = await apiUser(req);
  if (!u) return new Response("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await billingInScope({ id: u.id, role: u.role ?? "manager" }, id))) return new Response("Not found", { status: 404 });
  try {
    const { docx, title } = await renderDocxOnly(id);
    const name = `${title.replace(/[№/\\]/g, "").replace(/\s+/g, " ")}.docx`;
    return new Response(new Uint8Array(docx), {
      headers: {
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": `attachment; filename="document.docx"; filename*=UTF-8''${encodeURIComponent(name)}`,
        "cache-control": "private, no-store",
      },
    });
  } catch (e) {
    return new Response((e as Error).message, { status: 500 });
  }
}
