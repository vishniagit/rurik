import { defineConfig, devices } from "@playwright/test";
import { readFileSync } from "node:fs";

// E2E runs a production build on :3100 against the separate `ryurik_test` database.
const env = Object.fromEntries(
  readFileSync(".env", "utf8")
    .split("\n")
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]),
);
/** The e2e database: TEST_DATABASE_URL, or the app's URL with the database name swapped. Never the working database. */
function testDbUrl(appUrl: string, explicit?: string) {
  const u = new URL(explicit || appUrl);
  if (!explicit) u.pathname = "/ryurik_test";
  if (u.pathname !== "/ryurik_test") throw new Error(`e2e: refusing to use database «${u.pathname.slice(1)}» — the test database must be named ryurik_test`);
  return u.toString();
}
export const TEST_DB = testDbUrl(env.DATABASE_URL, env.TEST_DATABASE_URL);
export const TEST_FILES = "/srv/ryurik/files-e2e";
const TEST_ENV = {
  ...env, DATABASE_URL: TEST_DB, RYURIK_E2E: "1", RYURIK_QUEUE: "ryurik-e2e", FILES_DIR: TEST_FILES,
  ANTHROPIC_BASE_URL: "http://127.0.0.1:3199",
  TELEGRAM_API_ROOT: "http://127.0.0.1:3198",
  DADATA_API_ROOT: "http://127.0.0.1:3199/dadata",
  KEYS_DIR: "/srv/ryurik/backups-e2e/keys-ssh",
  RESTIC_CACHE_DIR: "/srv/ryurik/backups-e2e/restic-cache",
  TELEGRAM_SYNC_MS: "2000",
  DOCUMENTS_SYNC_MS: "3000",
  BACKUP_DIR: "/srv/ryurik/backups-e2e",
};
const PORT = 3100;

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    locale: "ru-RU",
    timezoneId: "Europe/Moscow",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } }, testMatch: /(mobile|zz-sweep)\.spec/ },
  ],
  webServer: [
    {
      command: "node tests/e2e/fake-telegram.mjs",
      wait: { stdout: /fake telegram listening/ },
      timeout: 20_000,
      reuseExistingServer: false,
    },
    {
      command: "node tests/e2e/fake-anthropic.mjs",
      wait: { stdout: /fake anthropic listening/ },
      timeout: 20_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm build && node server.mjs",
      url: `http://127.0.0.1:${PORT}/login`,
      timeout: 240_000,
      reuseExistingServer: false,
      env: { ...TEST_ENV, APP_URL: `http://127.0.0.1:${PORT}`, NEXT_DIST_DIR: ".next-e2e", NODE_ENV: "production", HOST: "127.0.0.1", PORT: String(PORT) },
    },
    {
      command: "node --conditions=react-server --import tsx src/worker/index.ts",
      wait: { stdout: /worker started/ },
      timeout: 60_000,
      reuseExistingServer: false,
      env: TEST_ENV,
    },
  ],
});
