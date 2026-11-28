import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { TEST_DB } from "../../playwright.config";
import { ADMIN } from "./helpers";

export default async function globalSetup() {
  const sql = postgres(TEST_DB, { max: 1 });
  await sql`TRUNCATE "user", session, account, verification, push_subscription, app_setting, mail_account CASCADE`;
  await sql.end();
  execFileSync("pnpm", ["-s", "seed:admin", "--email", ADMIN.email, "--name", ADMIN.name, "--password", ADMIN.password], {
    env: { ...process.env, DATABASE_URL: TEST_DB },
    stdio: "inherit",
  });
}
