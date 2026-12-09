import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { login, settle, SHOTS } from "./helpers";

const PAGES = [
  "/dashboard", "/inbox", "/clients", "/clients/contacts", "/deals", "/tasks", "/mail", "/documents", "/reports", "/calendar?view=week", "/calendar?view=month",
  "/settings", "/settings/users", "/settings/integrations", "/settings/ai", "/settings/mail", "/settings/telegram", "/settings/pipeline",
  "/settings/calendar", "/settings/templates", "/settings/documents", "/settings/import", "/settings/backups", "/settings/audit", "/settings/system",
  "/billing", "/billing/payments", "/billing/debts", "/billing/products", "/assistant", "/settings/security", "/settings/company",
  "/settings/automations", "/settings/alerts", "/chats", "/documents/contracts", "/mail?box=scheduled", "/mail?box=snoozed",
  "/consultations", "/consultations?view=all", "/m", "/m/tasks?seg=team", "/m/calendar?who=all", "/m/clients", "/knowledge", "/settings/crm", "/settings/mail-rules", "/settings/network", "/settings/leader", "/documents/trash", "/documents?folder=suggested",
];

for (const scheme of ["dark", "light"] as const) {
  test(`sweep ${scheme}: every page renders, no serious a11y issues, no horizontal scroll`, async ({ page }, info) => {
    test.setTimeout(400_000);
    await page.emulateMedia({ colorScheme: scheme });
    await login(page);
    await page.evaluate((s) => localStorage.setItem("theme", s), scheme);
    const problems: string[] = [];
    for (const path of PAGES) {
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const res = await page.goto(path);
      expect(res?.status(), path).toBeLessThan(400);
      await page.waitForLoadState("networkidle");
      await settle(page);
      if (errors.length) problems.push(`${path}: JS error ${errors[0]}`);
      // Against the device width: on a phone an overflowing page widens window.innerWidth along with itself.
      const overflow = await page.evaluate((width) => document.documentElement.scrollWidth - width, page.viewportSize()!.width);
      if (overflow > 1) problems.push(`${path}: horizontal overflow ${overflow}px`);
      const { violations } = await new AxeBuilder({ page }).analyze();
      for (const v of violations.filter((x) => ["serious", "critical"].includes(x.impact ?? ""))) {
        problems.push(`${path}: ${v.id} — ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(", ")}`);
      }
      page.removeAllListeners("pageerror");
      if (["/dashboard", "/clients", "/deals", "/reports", "/settings"].includes(path)) {
        await page.screenshot({ path: `${SHOTS}/sweep-${info.project.name}-${scheme}${path.replace(/[/?=]/g, "_")}.png` });
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
