import { execFileSync } from "node:child_process";
import postgres from "postgres";
import { rmSync, mkdirSync } from "node:fs";
import { TEST_DB, TEST_FILES } from "../../playwright.config";
import { ADMIN } from "./helpers";

export default async function globalSetup() {
  const sql = postgres(TEST_DB, { max: 1 });
  // Last line of defence before TRUNCATE: talk only to a database that really is ryurik_test.
  const [{ name }] = await sql<{ name: string }[]>`select current_database() as name`;
  if (name !== "ryurik_test") throw new Error(`e2e: connected to «${name}», not ryurik_test — stopping before any data is touched`);
  await sql`TRUNCATE "user", session, account, verification, push_subscription, app_setting, mail_account,
    client, contact, deal, task, note, activity, audit_log, folder, document, document_version,
    mail_thread, mail_message, mail_sync_state, inbox_item, ai_feedback, calendar_event,
    telegram_account, telegram_link_code, telegram_item_message, calendar_feed_token,
    two_factor, product, deal_item, billing_doc, payment, bank_import, automation_rule, automation_run, assistant_chat, mail_outbox, mail_followup, client_chat, client_chat_message, calendar_sync, calendar_sync_item, notification, consultation, consultation_type, service_package, custom_field, mail_label, mail_rule, mail_signature, knowledge_article CASCADE`;
  await sql`DELETE FROM dictionary_item WHERE dictionary = 'deal_loss_reason'`;
  await sql`DELETE FROM app_setting WHERE key IN ('backup', 'templates', 'push')`;
  // Fresh GreenMail (test mail server) for mail specs.
  execFileSync("docker", ["compose", "-f", "compose.dev.yaml", "--env-file", ".env", "--profile", "test", "up", "-d", "--force-recreate", "greenmail", "radicale"], { stdio: "ignore" });
  rmSync(TEST_FILES, { recursive: true, force: true });
  rmSync(`${TEST_FILES}.location`, { force: true });
  rmSync("/srv/ryurik/storage-e2e", { recursive: true, force: true });
  rmSync("/srv/ryurik/backups-e2e", { recursive: true, force: true });
  mkdirSync(TEST_FILES, { recursive: true });
  await sql`DELETE FROM pipeline_stage WHERE name NOT IN ('Новая', 'Переговоры', 'Предложение', 'Счёт выставлен', 'Успешно', 'Проиграна')`;
  await sql.end();
  execFileSync("pnpm", ["-s", "seed:admin", "--email", ADMIN.email, "--name", ADMIN.name, "--password", ADMIN.password], {
    env: { ...process.env, DATABASE_URL: TEST_DB },
    stdio: "inherit",
  });
}
