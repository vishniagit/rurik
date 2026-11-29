/**
 * Watchdog, run every few minutes by the systemd timer `ryurik-watchdog.timer`:
 *   node --conditions=react-server --import tsx src/worker/watchdog.ts
 * A separate short-lived process, so it can report that the worker or the app is down.
 */
import "dotenv/config";
import { alertsTick } from "@/server/system/alerts";
import { queue } from "@/lib/queue";
import { db } from "@/db";

const timer = setTimeout(() => { console.error("watchdog timeout"); process.exit(2); }, 120_000);
alertsTick()
  .then((r) => {
    const bad = r.checks.filter((c) => !c.ok).map((c) => c.id);
    console.log(`checks: ${r.checks.length}, failing: ${bad.join(", ") || "none"}, sent: ${r.sent}`);
  })
  .catch((e) => { console.error("watchdog failed", e); process.exitCode = 1; })
  .finally(async () => {
    clearTimeout(timer);
    await queue().close().catch(() => undefined);
    await (db as unknown as { $client?: { end: () => Promise<void> } }).$client?.end().catch(() => undefined);
    process.exit();
  });
