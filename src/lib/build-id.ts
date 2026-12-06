import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";

let cached: string | null = null;

/** Id of the build this server runs (Next writes it to <distDir>/BUILD_ID); "dev" in development. */
export function buildId() {
  if (cached) return cached;
  try {
    cached = readFileSync(join(/* turbopackIgnore: true */ process.cwd(), process.env.NEXT_DIST_DIR || ".next", "BUILD_ID"), "utf8").trim() || "dev";
  } catch {
    cached = "dev";
  }
  return cached;
}
