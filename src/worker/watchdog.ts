/**
 * Watchdog, run every few minutes by the systemd timer `ryurik-watchdog.timer`:
 *   node --conditions=react-server --import tsx src/worker/watchdog.ts
 * A separate short-lived process, so it can report that the worker or the app is down.
 */
import "dotenv/config";
import { alertContact, alertsTick } from "@/server/system/alerts";
import { infrastructureDown, infrastructureUp, rememberContact } from "@/server/system/alert-fallback";
import { allQueues } from "@/lib/queue";
import { db } from "@/db";

// A hung database or Redis connection: alert through the fallback channel, then give up.
const timer = setTimeout(() => {
  console.error("watchdog timeout");
  void infrastructureDown("самопроверка не дождалась ответа за 90 секунд").catch(() => 0).finally(() => process.exit(2));
  setTimeout(() => process.exit(2), 20_000).unref();
}, 90_000);
alertsTick()
  .then(async (r) => {
    const bad = r.checks.filter((c) => !c.ok).map((c) => c.id);
    console.log(`checks: ${r.checks.length}, failing: ${bad.join(", ") || "none"}, sent: ${r.sent}`);
    // The database and Redis answered: keep the out-of-band contact fresh and close an outage if there was one.
    await rememberContact(await alertContact()).catch((e) => console.error("alert fallback: cannot save contact", e.message));
    const n = await infrastructureUp().catch(() => 0);
    if (n) console.log(`database/redis back, sent: ${n}`);
  })
  .catch(async (e) => {
    console.error("watchdog failed", e);
    process.exitCode = 1;
    const n = await infrastructureDown((e as Error).message ?? String(e)).catch((err) => { console.error("alert fallback failed", err); return 0; });
    console.log(`database/redis unreachable, fallback alert sent: ${n}`);
  })
  .finally(async () => {
    clearTimeout(timer);
    await Promise.all(allQueues().map((q) => q.close().catch(() => undefined)));
    await (db as unknown as { $client?: { end: () => Promise<void> } }).$client?.end().catch(() => undefined);
    process.exit();
  });
