import { buildId } from "@/lib/build-id";

export const dynamic = "force-dynamic";

/** Which build is live: open pages compare it with their own to offer a reload after a deploy. */
export function GET() {
  return Response.json({ build: buildId() }, { headers: { "cache-control": "no-store" } });
}
