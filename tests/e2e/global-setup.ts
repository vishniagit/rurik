import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { rmSync, mkdirSync } from "node:fs";
import { TEST_DB, TEST_FILES } from "../../playwright.config";
import { ADMIN } from "./helpers";

export default async function globalSetup() {
  const sql = postgres(TEST_DB, { max: 1 });
  await sql`TRUNCATE "user", session, account, verification, push_subscription, app_setting, mail_account,
    client, contact, deal, task, note, activity, audit_log, folder, document, document_version CASCADE`;
  rmSync(TEST_FILES, { recursive: true, force: true });
  mkdirSync(TEST_FILES, { recursive: true });
  await sql`DELETE FROM pipeline_stage WHERE name NOT IN ('Новая', 'Переговоры', 'Предложение', 'Счёт выставлен', 'Успешно', 'Проиграна')`;
  await sql.end();
  execFileSync("pnpm", ["-s", "seed:admin", "--email", ADMIN.email, "--name", ADMIN.name, "--password", ADMIN.password], {
    env: { ...process.env, DATABASE_URL: TEST_DB },
    stdio: "inherit",
  });
}
